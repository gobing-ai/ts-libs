import type { DbBatchOp } from '@gobing-ai/ts-db';
import {
    ambientRuntimePaths,
    createNodeFileSystem,
    type FileSystem,
    getProcessEnv,
    type ReadStreamLine,
    type RuntimePaths,
    resolvePath,
    walkDir,
} from '@gobing-ai/ts-runtime';
import { throwIfImportAborted } from './cancellation';
import { validateCapabilityOrigins } from './capability';
import { sha256 } from './hash';
import {
    applyHistoryImportSchema,
    checkpointUpsertOp,
    codexUsageAttributionUpdateOp,
    ensureTargetTable,
    ledgerExistingHashes,
    ledgerInsertOp,
    loadSourceCheckpoints,
    reconcileFullImport,
    recordInsertOp,
    resetCheckpoints,
    resolveSkillCallRows,
    skillCallOutcomeUpdateOp,
    targetTableFor,
    toolCallDurationUpdateOp,
    toolCallResultBytesUpdateOp,
} from './jsonl-importer-dao';
import { claudeToolResultTiming, type OmpToolResultTiming, ompToolResultTiming, timestampToEpochMs } from './mappers';
import { redactRecord } from './redaction';
import { resolveSourceDefinition } from './sources';
import type {
    ImportIssue,
    ImportOptions,
    ImportResult,
    JsonObject,
    ReconcileSummary,
    SourceDefinition,
    TransformContext,
} from './types';
import { zstdDecompress } from './zstd';

interface SplitRecord {
    readonly targetTable: string;
    readonly raw: JsonObject;
}

// ---------------------------------------------------------------------------
// Task 0564 R1 — tool-call duration attach (omp)
//
// A toolCall row is emitted while handling its assistant message (SplitEntry is
// insert-only, so the duration cannot ride the mapper's split path); the
// duration arrives on a LATER toolResult line. The attach therefore lives in the
// streaming loop, keyed on (source, session_id, call_id) per the frozen contract:
//   - `details.wallTimeMs` is the tool's own measured wall time — used as-is,
//     rounded, NEVER clamped or second-guessed (guards are fallback-only);
//   - otherwise the fallback `toolResult.timestamp − toolCall message timestamp`
//     when both are parseable AND the delta is in [0, 3_600_000]; an implausible
//     delta stays NULL so the unmeasured count stays honest;
//   - started_at is written alongside a FALLBACK figure so it is auditable; the
//     mapper already stamped the issuing message's ts as started_at, so a
//     wallTimeMs attach keeps that start (COALESCE) and leaves completed_at NULL
//     (E21 R2) — a native pi bound still replaces it because a non-null value wins.
//     The two measurement paths stay distinguishable through completed_at;
//   - an unmatched toolCallId attaches nothing and never fails the import.
//
// The in-memory map covers the common (fresh-import) case without extra queries;
// a toolResult whose tool-call line was imported by an earlier checkpointed run
// (resume) resolves through a DB lookup instead, so a mid-file checkpoint loses
// no earlier duration.
// ---------------------------------------------------------------------------

interface PendingToolCall {
    readonly recordHash: string;
    /** Assistant-message timestamp (epoch ms) — the fallback's start bound. */
    readonly messageTsMs: number | undefined;
}

const TOOL_CALL_KEY_SEP = '\u0000';

function toolCallKey(source: string, sessionId: string, callId: string): string {
    return `${source}${TOOL_CALL_KEY_SEP}${sessionId}${TOOL_CALL_KEY_SEP}${callId}`;
}

/** Observed result signal that can upgrade a paired skill-call row (E93 task 1028 §8.2). */
interface SkillResultSignal {
    readonly callId: string;
    readonly status: 'ok' | 'error';
    readonly completedAtMs: number | undefined;
    readonly durationMs: number | undefined;
}

/**
 * Detect a tool-result / dispatch-outcome record whose call id may pair a skill row:
 * omp + pi toolResult envelopes, claude tool_result blocks, codex function_call_output
 * items. Null when the record carries no pairable result (detection stays source-native).
 */
function skillResultSignal(source: string, raw: JsonObject): SkillResultSignal | null {
    if (source === 'omp' || source === 'pi') {
        const timing = ompToolResultTiming(raw as Record<string, unknown>);
        if (timing === null) return null;
        return {
            callId: timing.toolCallId,
            status: timing.isError ? 'error' : 'ok',
            completedAtMs: timing.timestampMs,
            durationMs: timing.wallTimeMs,
        };
    }
    if (source === 'claude') {
        const timing = claudeToolResultTiming(raw as Record<string, unknown>);
        if (timing === null) return null;
        return {
            callId: timing.toolCallId,
            status: timing.isError ? 'error' : 'ok',
            completedAtMs: timing.timestampMs,
            durationMs: timing.durationMs,
        };
    }
    if (source === 'codex') {
        const payload = (raw.payload ?? raw) as Record<string, unknown>;
        if (String(payload.type ?? '') !== 'function_call_output') return null;
        const callId = typeof payload.call_id === 'string' ? payload.call_id : undefined;
        if (callId === undefined || callId.length === 0) return null;
        // Codex carries no envelope-level error flag, but its shell output body does:
        // non-zero metadata.exit_code or an explicit is_error/error flag is a failed
        // dispatch. Text-only outputs stay ok (documented source-evidence limit).
        let status: 'ok' | 'error' = 'ok';
        const outputText = typeof payload.output === 'string' ? payload.output : undefined;
        if (outputText !== undefined) {
            try {
                const parsed: unknown = JSON.parse(outputText);
                if (typeof parsed === 'object' && parsed !== null) {
                    const body = parsed as Record<string, unknown>;
                    const meta = body.metadata;
                    const exitCode =
                        typeof meta === 'object' && meta !== null
                            ? (meta as Record<string, unknown>).exit_code
                            : undefined;
                    if (typeof exitCode === 'number' && exitCode !== 0) status = 'error';
                    else if (body.is_error === true || body.error === true) status = 'error';
                }
            } catch {
                // not JSON — text-only output, keep the dispatch-ok default
            }
        }
        return {
            callId,
            status,
            completedAtMs: timestampToEpochMs(raw.timestamp),
            durationMs: undefined,
        };
    }
    return null;
}

/** Resolve a tool-call row this run did not see (its line is behind the checkpoint). */
async function resolveToolCallRow(
    db: ImportOptions['db'],
    source: string,
    sessionId: string,
    callId: string,
): Promise<PendingToolCall | undefined> {
    const row = await db.queryFirst<{ recordHash: string; messageTs: string | null }>(
        `SELECT tc.record_hash AS recordHash, m.ts AS messageTs
         FROM history_tool_call tc
         LEFT JOIN history_message m ON m.record_hash = tc.message_hash
         WHERE tc.source = ? AND tc.session_id = ? AND tc.call_id = ?`,
        source,
        sessionId,
        callId,
    );
    if (row === undefined || row === null) return undefined;
    return { recordHash: row.recordHash, messageTsMs: timestampToEpochMs(row.messageTs) };
}

/**
 * Compute the attachable duration for a toolResult, or null when nothing should
 * be written (implausible fallback delta → row stays NULL → counts unmeasured).
 */
function attachableDuration(
    timing: OmpToolResultTiming,
    messageTsMs: number | undefined,
): { startedAt: string | null; completedAt: string | null; durationMs: number } | null {
    if (timing.wallTimeMs !== undefined) {
        // The tool's own measurement — no clamping, no sanity check. pi carries
        // native bounds in details.toolMetadata (task 1131 R2); persist them when
        // present so native and fallback durations stay distinguishable.
        return {
            startedAt: timing.startedAtMs !== undefined ? new Date(timing.startedAtMs).toISOString() : null,
            completedAt: timing.completedAtMs !== undefined ? new Date(timing.completedAtMs).toISOString() : null,
            durationMs: Math.round(timing.wallTimeMs),
        };
    }
    if (timing.timestampMs === undefined || messageTsMs === undefined) return null;
    const delta = timing.timestampMs - messageTsMs;
    // Guard rails apply to the fallback ONLY: negative or > 1h is implausible.
    if (!Number.isFinite(delta) || delta < 0 || delta > 3_600_000) return null;
    return {
        startedAt: new Date(messageTsMs).toISOString(),
        completedAt: new Date(timing.timestampMs).toISOString(),
        durationMs: Math.round(delta),
    };
}

/** Run the JSONL import pipeline for one source.
 *
 * @param source - Either a built-in source identifier resolved from the
 *   registry, or a fully-specified {@link SourceDefinition} for a custom
 *   source. Unknown strings throw {@link HistoryImportError}; custom
 *   definitions are validated before any I/O.
 * @param options - Importer options (database, roots/files, mode, etc.).
 */
export async function runJsonlImport(source: string | SourceDefinition, options: ImportOptions): Promise<ImportResult> {
    // Cancellation boundary (feature A21): before ANY invocation-owned write, including the
    // schema setup below. An already-aborted signal must leave the database untouched.
    throwIfImportAborted(options.signal);
    const definition = resolveSourceDefinition(source);
    const resolvedSource = definition.source;
    const fileSystem = options.fileSystem ?? createNodeFileSystem();
    // E93 task 1028: validate capability origins BEFORE any write (schema included) — a
    // malformed origin rejects the run without touching the database.
    const capabilityOrigins = validateCapabilityOrigins(options.capabilityOrigins);
    await applyHistoryImportSchema(options.db);

    const mode = options.mode ?? 'incremental';
    const files = await discoverFiles(definition, options.roots, options.files, fileSystem, options.paths);
    // Cancellation boundary: file discovery can walk many roots; a signal firing during it
    // must stop before the full-mode checkpoint reset (an invocation-owned write).
    throwIfImportAborted(options.signal);
    if (mode === 'full' && !options.dryRun) {
        await resetCheckpoints(options.db, resolvedSource, files);
    }

    const parseErrors: ImportIssue[] = [];
    const validationErrors: ImportIssue[] = [];
    let processedLines = 0;
    let importedRecords = 0;
    let skippedDuplicates = 0;
    let unknownRecords = 0;
    let skippedCorruptLines = 0;
    let skippedUnchangedFiles = 0;
    let checkpointUpdates = 0;
    const ensuredTargetTables = new Set<string>();
    // Full-mode desired set (R1, task 0504): every record hash the current source produces.
    // ReconcileFullImport diffs this against the persisted ledger to retire stale rows.
    const desiredHashes = new Set<string>();

    // Task 0564 R1: tool-call rows emitted by earlier assistant lines, keyed by
    // (source, session_id, call_id) so a later toolResult line can attach its duration.
    const toolCallRows = new Map<string, PendingToolCall>();
    // E93 task 1028: skill-call rows prepared by this run, keyed like toolCallRows —
    // result pairing updates every row sharing the (source, session, call) identity.
    const skillCallRows = new Map<string, string[]>();
    // Bounded capability-conflict findings across the whole run (dedup by reason).
    const capabilityConflictSeen = new Set<string>();
    let capabilityConflictFindings = 0;

    // 0678 R3: codex token_count events carry usage on a meta row; the numbers belong
    // to the most recent assistant message of that session.
    const codexLastAssistant = new Map<string, string>();

    // 0675 R5: one query per source replaces the per-file SELECT in this loop.
    // Only incremental mode consults checkpoints; full/force-file read everything.
    const checkpoints = mode === 'incremental' ? await loadSourceCheckpoints(options.db, resolvedSource) : undefined;

    for (const file of files) {
        // Cancellation boundary: stop before starting another file's work.
        throwIfImportAborted(options.signal);
        const entry = checkpoints?.get(file);
        const checkpoint = entry?.line ?? 0;
        // Taken BEFORE the read: the post-loop stamp records this identity, so a line a live
        // producer appends mid-read changes (size, mtimeMs) and the next run reads it from the
        // checkpoint. A stat taken after the read could include that unread tail and skip it.
        const statBefore = checkpoints !== undefined ? await safeStat(fileSystem, file) : null;
        if (
            statBefore !== null &&
            entry !== undefined &&
            statBefore.size === entry.size &&
            statBefore.mtimeMs === entry.mtimeMs
        ) {
            // 0675 R2: identity short-circuit — skip the whole file when (size, mtimeMs) both match.
            // Fail open on any stat problem; never applies to full/force-file (checkpoints is undefined there).
            skippedUnchangedFiles += 1;
            continue;
        }
        let lineNumber = 0;
        // Last line number whose producer newline was present. An unterminated final
        // line is a write still in progress — the checkpoint must never advance past
        // it, or the completed record is silently lost on the next incremental run
        // (2026-10-14 17:40 history-refresh failure: a live session's torn tail was
        // recorded as a parse error, degraded the source, and exited the scheduler job 2).
        let terminatedLineNumber = 0;
        // Lines that reached the write phase (parsed, validated, batched — including
        // ledger dedup) are fully persisted atomically with a per-line checkpoint op,
        // so the final stamp must never fall below the last of them even when the
        // producer's trailing newline has not landed yet.
        let lastWritePhaseLineNumber = 0;
        for await (const { text: rawLine, terminated } of readLines(fileSystem, file)) {
            // Cancellation boundary between bounded per-line batches: a batch already in
            // flight settled above (its record + ledger + checkpoint writes commit
            // atomically), so rejecting here never leaves a partial line behind.
            throwIfImportAborted(options.signal);
            lineNumber += 1;
            if (terminated) terminatedLineNumber = lineNumber;
            const line = rawLine.trim();
            if (line.length === 0 || lineNumber <= checkpoint) continue;
            processedLines += 1;

            // A torn tail is not corruption: exempt it from parse/validation errors
            // (mirrors the agy 0623 / dsh 0067 skip rulings, generalized to every live
            // producer) and never checkpoint past it — the next run re-reads the line
            // once the producer finishes the append.
            const incompleteTail = !terminated;

            const raw = parseJsonLine(
                line,
                file,
                lineNumber,
                incompleteTail ? [] : parseErrors,
                definition.corruptLinePolicy,
            );
            if (raw === undefined) {
                if (!incompleteTail && definition.corruptLinePolicy === 'skip') skippedCorruptLines += 1;
                continue;
            }

            const splitRecords = splitRawRecord(definition, raw, {
                source: resolvedSource,
                sourceFile: file,
                sourceLine: lineNumber,
                splitIndex: 0,
                capabilityOrigins,
            });
            let lineSucceeded = false;
            // Atomic per-record acceptance (R2, task 0504): a schema-invalid split rejects the
            // WHOLE line, so no partially accepted rows (or orphaned tool-call rows with a
            // dangling message_hash) can be left behind by one bad split.
            let lineRejected = false;

            // First pass: normalize, validate, redact, compute recordHash for every entry.
            interface PreparedEntry {
                readonly split: SplitRecord;
                readonly splitIndex: number;
                readonly normalized: JsonObject;
                readonly recordHash: string;
            }
            const prepared: PreparedEntry[] = [];
            for (let splitIndex = 0; splitIndex < splitRecords.length; splitIndex += 1) {
                const split = splitRecords[splitIndex];
                if (split === undefined) continue;
                const normalized = normalizeRecord(definition, split.raw, {
                    source: resolvedSource,
                    sourceFile: file,
                    sourceLine: lineNumber,
                    splitIndex,
                    capabilityOrigins,
                });
                const parsed = definition.schema.safeParse(normalized);
                if (!parsed.success) {
                    if (!incompleteTail) {
                        validationErrors.push({
                            sourceFile: file,
                            sourceLine: lineNumber,
                            reason: parsed.error.issues.map((issue) => issue.message).join('; '),
                        });
                    }
                    lineRejected = true;
                    continue;
                }

                const redacted = redactRecord(parsed.data, options.redactionRules);
                lineSucceeded = true;
                const recordHash = sha256({
                    source: resolvedSource,
                    sourceFile: file,
                    sourceLine: lineNumber,
                    splitIndex,
                    record: redacted,
                });
                desiredHashes.add(recordHash);
                prepared.push({ split, splitIndex, normalized: redacted, recordHash });
            }

            // A rejected line is reported (validationErrors above) but never persisted — no
            // second pass, no checkpoint advance, no partial rows from this record.
            if (lineRejected) continue;
            lastWritePhaseLineNumber = lineNumber;

            // E93 task 1028: bounded capability-conflict findings. A conflict is evidence,
            // not a rejection — the row persists with unknown capability facts and the
            // finding is reported once per distinct reason (hard cap 10 per run).
            for (const entry of prepared) {
                if (entry.split.targetTable !== 'history_skill_call') continue;
                const conflict = entry.normalized._capabilityConflict;
                if (typeof conflict !== 'string' || conflict.length === 0) continue;
                if (capabilityConflictSeen.has(conflict) || capabilityConflictFindings >= 10) continue;
                capabilityConflictSeen.add(conflict);
                capabilityConflictFindings += 1;
                validationErrors.push({ sourceFile: file, sourceLine: lineNumber, reason: conflict });
            }

            // E93 task 1028: register this line's skill-call rows for result pairing (same
            // shape as the toolCallRows registration above; runs over ALL prepared entries
            // because pairing targets a deterministic record_hash).
            for (const entry of prepared) {
                const callId = entry.normalized.call_id;
                if (
                    entry.split.targetTable === 'history_skill_call' &&
                    typeof callId === 'string' &&
                    callId.length > 0 &&
                    typeof entry.normalized.session_id === 'string'
                ) {
                    const key = toolCallKey(resolvedSource, entry.normalized.session_id, callId);
                    const hashes = skillCallRows.get(key) ?? [];
                    hashes.push(entry.recordHash);
                    skillCallRows.set(key, hashes);
                }
            }

            // Task 0564 R1 (omp): register this line's tool-call rows for later duration
            // attach. Runs over ALL prepared entries — including duplicates — because a
            // re-imported line's row already exists and its duration UPDATE still targets
            // the same deterministic record_hash. The assistant message timestamp is the
            // fallback's start bound; every call in one message shares it.
            if (definition.source === 'omp' || definition.source === 'claude') {
                // omp only: assistant-message timestamps are the fallback duration's
                // start bound. claude attaches result_bytes only — no fallback
                // duration exists natively (never-fabricate, 0624 R2).
                const assistantTs = definition.source === 'omp' ? new Map<string, number | undefined>() : null;
                if (assistantTs !== null) {
                    for (const entry of prepared) {
                        if (
                            entry.split.targetTable === 'history_message' &&
                            entry.normalized.role === 'assistant' &&
                            typeof entry.normalized.session_id === 'string'
                        ) {
                            assistantTs.set(
                                `${entry.normalized.session_id}${TOOL_CALL_KEY_SEP}${entry.normalized.seq}`,
                                timestampToEpochMs(entry.normalized.ts),
                            );
                        }
                    }
                }
                for (const entry of prepared) {
                    const callId = entry.normalized.call_id;
                    if (
                        entry.split.targetTable === 'history_tool_call' &&
                        typeof callId === 'string' &&
                        callId.length > 0 &&
                        typeof entry.normalized.session_id === 'string'
                    ) {
                        toolCallRows.set(toolCallKey(resolvedSource, entry.normalized.session_id, callId), {
                            recordHash: entry.recordHash,
                            messageTsMs: assistantTs?.get(
                                `${entry.normalized.session_id}${TOOL_CALL_KEY_SEP}${entry.normalized.seq}`,
                            ),
                        });
                    }
                }
            }

            // Chunked ledger lookup (task 0060 F9): one `IN (...)` query per ≤200 hashes
            // instead of a SELECT per record; duplicates are dropped before the write pass.
            const existing = await ledgerExistingHashes(
                options.db,
                prepared.map((e) => e.recordHash),
            );
            const accepted = prepared.filter((entry) => {
                if (existing.has(entry.recordHash)) {
                    skippedDuplicates += 1;
                    return false;
                }
                return true;
            });

            if (!options.dryRun) {
                for (const entry of accepted) {
                    if (ensuredTargetTables.has(entry.split.targetTable)) continue;
                    await ensureTargetTable(options.db, entry.split.targetTable);
                    ensuredTargetTables.add(entry.split.targetTable);
                }
            }

            // Second pass: resolve _messageSplitIndex → message_hash, then batch.
            const recordHashBySplitIndex = new Map(prepared.map((e) => [e.splitIndex, e.recordHash] as const));
            const ops: DbBatchOp[] = [];
            for (const entry of accepted) {
                const { split, splitIndex, normalized, recordHash } = entry;
                if (normalized.disposition === 'unknown') {
                    unknownRecords += 1;
                }
                // Resolve _messageSplitIndex if present (tool call → parent message linkage).
                const msgSplitIdx = normalized._messageSplitIndex as number | undefined;
                delete normalized._messageSplitIndex;
                if (msgSplitIdx !== undefined && typeof msgSplitIdx === 'number') {
                    const msgHash = recordHashBySplitIndex.get(msgSplitIdx);
                    if (msgHash !== undefined) {
                        normalized.message_hash = msgHash;
                    }
                }
                if (!options.dryRun) {
                    // 0678 R3 (codex): a meta row carrying `_codexUsageCarrier` contributes its
                    // numbers to the latest assistant message instead of itself; with no known
                    // target the usage stays unattributed — never reattached to a wrong row.
                    const carrier = normalized._codexUsageCarrier as
                        | { input: number | null; output: number | null; cacheRead: number | null }
                        | undefined;
                    delete normalized._codexUsageCarrier;
                    if (
                        carrier !== undefined &&
                        typeof normalized.session_id === 'string' &&
                        codexLastAssistant.has(normalized.session_id)
                    ) {
                        const lastHash = codexLastAssistant.get(normalized.session_id);
                        if (lastHash !== undefined) {
                            ops.push(
                                codexUsageAttributionUpdateOp(lastHash, {
                                    input: carrier.input,
                                    output: carrier.output,
                                    cacheRead: carrier.cacheRead,
                                }),
                            );
                        }
                    }
                    // Record row + ledger row join one batch op pair — a crash between the two
                    // writes is impossible (task 0060 F9).
                    ops.push(
                        recordInsertOp(
                            split.targetTable,
                            recordHash,
                            file,
                            lineNumber,
                            splitIndex,
                            normalized,
                            options.now,
                        ),
                    );
                    ops.push(
                        ledgerInsertOp(
                            recordHash,
                            resolvedSource,
                            file,
                            lineNumber,
                            splitIndex,
                            split.targetTable,
                            options.now,
                        ),
                    );
                    // 0678 R3 (codex): remember this session's latest assistant row so a
                    // following token_count meta row can attribute its usage to it.
                    if (
                        definition.source === 'codex' &&
                        split.targetTable === 'history_message' &&
                        normalized.role === 'assistant' &&
                        typeof normalized.session_id === 'string'
                    ) {
                        codexLastAssistant.set(normalized.session_id, recordHash);
                    }
                }
                importedRecords += 1;
            }

            if (!options.dryRun && lineSucceeded) {
                // Task 0564 R1 (omp): attach tool durations from this line's toolResult
                // message. Unmatched toolCallIds attach nothing and never fail the import;
                // an implausible fallback delta stays NULL (unmeasured). The UPDATEs ride
                // this line's batch — idempotent, so re-imports and post-resume tail
                // reprocessing write the same values.
                if (definition.source === 'omp' || definition.source === 'pi') {
                    const timing = ompToolResultTiming(raw);
                    if (timing !== null) {
                        // pi normalizes toolResult envelopes to role `user` (piRole), so the
                        // role match must accept both shapes (task 1131 R2).
                        const resultEntry = prepared.find(
                            (entry) =>
                                entry.split.targetTable === 'history_message' &&
                                (entry.normalized.role === 'toolresult' ||
                                    (definition.source === 'pi' && entry.normalized.role === 'user')),
                        );
                        const sessionId = resultEntry?.normalized.session_id;
                        if (typeof sessionId === 'string') {
                            let pending = toolCallRows.get(toolCallKey(resolvedSource, sessionId, timing.toolCallId));
                            if (pending === undefined) {
                                // The tool-call line sits behind this run's checkpoint — the
                                // row exists from an earlier import; resolve it from the DB.
                                pending = await resolveToolCallRow(
                                    options.db,
                                    resolvedSource,
                                    sessionId,
                                    timing.toolCallId,
                                );
                            }
                            if (pending !== undefined) {
                                const duration = attachableDuration(timing, pending.messageTsMs);
                                if (duration !== null) {
                                    ops.push(
                                        toolCallDurationUpdateOp(
                                            pending.recordHash,
                                            duration.startedAt,
                                            duration.completedAt,
                                            duration.durationMs,
                                        ),
                                    );
                                }
                            }
                        }
                    }
                }
                // Task 0624 R2 (claude): attach native durations and result sizes from this line's
                // tool_result blocks. Pairing is by `tool_use_id` → `call_id`
                // (source ∘ session ∘ call), the same key the omp branch uses.
                // Missing native timing stays NULL; the timestamp fallback does not extend to claude.
                if (definition.source === 'claude') {
                    const timing = claudeToolResultTiming(raw);
                    if (timing !== null) {
                        const resultEntry = prepared.find((entry) => entry.split.targetTable === 'history_message');
                        const sessionId = resultEntry?.normalized.session_id;
                        if (typeof sessionId === 'string') {
                            let pending = toolCallRows.get(toolCallKey(resolvedSource, sessionId, timing.toolCallId));
                            if (pending === undefined) {
                                pending = await resolveToolCallRow(
                                    options.db,
                                    resolvedSource,
                                    sessionId,
                                    timing.toolCallId,
                                );
                            }
                            if (pending !== undefined) {
                                ops.push(toolCallResultBytesUpdateOp(pending.recordHash, timing.resultBytes));
                                if (timing.durationMs !== undefined) {
                                    ops.push(
                                        toolCallDurationUpdateOp(pending.recordHash, null, null, timing.durationMs),
                                    );
                                }
                            }
                        }
                    }
                }
                // E93 task 1028: a arriving result upgrades every skill-call row sharing
                // its call id — status ok/error (+ completed_at and native duration when
                // observed). Never fabricates timing; unpaired results attach nothing.
                const skillResult = skillResultSignal(definition.source, raw);
                if (skillResult !== null) {
                    const sessionId = prepared.find((entry) => typeof entry.normalized.session_id === 'string')
                        ?.normalized.session_id;
                    if (typeof sessionId === 'string') {
                        const inRun = skillCallRows.get(toolCallKey(resolvedSource, sessionId, skillResult.callId));
                        const hashes: readonly string[] =
                            inRun ??
                            // The skill-call line sits behind this run's checkpoint — the
                            // rows exist from an earlier import; resolve them from the DB.
                            (await resolveSkillCallRows(options.db, resolvedSource, sessionId, skillResult.callId));
                        for (const recordHash of hashes) {
                            ops.push(
                                skillCallOutcomeUpdateOp(
                                    recordHash,
                                    skillResult.status,
                                    skillResult.completedAtMs === undefined
                                        ? null
                                        : new Date(skillResult.completedAtMs).toISOString(),
                                    skillResult.durationMs === undefined ? null : skillResult.durationMs,
                                ),
                            );
                        }
                    }
                }
                // Checkpoint upsert joins the same batch so an accepted line can never be
                // re-imported after a mid-batch crash.
                ops.push(checkpointUpsertOp(resolvedSource, file, lineNumber, options.now));
                if (ops.length > 0) {
                    await options.db.batch(ops);
                    checkpointUpdates += 1;
                }
            }
        }
        // 0675 R1/R4 (relocated from the per-line loop for feature A21): stamp file identity
        // once per READ file, only after the file's line loop COMPLETED. A cancelled run
        // throws at the per-line boundary above and must not arm the identity short-circuit:
        // a mid-file checkpoint carrying full-file identity would make the next incremental
        // run skip the whole file and silently lose the un-imported tail. "Once per read file
        // (never for skipped ones)" is also what self-heals legacy rows whose stored identity
        // is NULL — without a stamp a fully-imported database never arms the short-circuit.
        // Skipped when nothing changed since the stored checkpoint to keep no-op runs
        // write-free. A stored entry WITHOUT identity is stamped too: that is the only
        // state in which the file was read (the short-circuit only fires on a full
        // identity), so the read is exactly when the missing identity can be captured.
        // Refusing to stamp it left every legacy/pre-migration row — and every row a
        // killed run nulled mid-file — permanently unarmed, re-reading its whole file on
        // every incremental tick (Dec 2026 history-refresh: 8.5k JSONL files, 3.3 GB, per
        // tick, until the 600s job deadline fired).
        if (!options.dryRun && mode === 'incremental' && statBefore !== null) {
            // No stored entry means first-ever import. A stored NULL identity never equals a
            // stat, so it counts as changed — the line loop above read that file to EOF (an
            // aborted run throws before this point), so the stamp is safe.
            if (entry === undefined || entry.size !== statBefore.size || entry.mtimeMs !== statBefore.mtimeMs) {
                await options.db.batch([
                    checkpointUpsertOp(
                        resolvedSource,
                        file,
                        Math.max(terminatedLineNumber, checkpoint, lastWritePhaseLineNumber),
                        options.now,
                        {
                            size: statBefore.size,
                            mtimeMs: statBefore.mtimeMs,
                        },
                    ),
                ]);
                checkpointUpdates += 1;
            }
        }
    }
    // Cancellation boundary: stop before the full-mode reconciliation deletes.
    throwIfImportAborted(options.signal);
    let reconciliation: ReconcileSummary | undefined;
    if (mode === 'full') {
        reconciliation = await reconcileFullImport(
            options.db,
            resolvedSource,
            desiredHashes,
            files,
            options.dryRun ?? false,
        );
    }

    return {
        source: resolvedSource,
        mode,
        scannedFiles: files.length,
        processedLines,
        importedRecords,
        skippedDuplicates,
        skippedCorruptLines,
        skippedUnchangedFiles,
        unknownRecords,
        parseErrors,
        validationErrors,
        checkpointUpdates,
        reconciliation,
    };
}

function parseJsonLine(
    line: string,
    sourceFile: string,
    sourceLine: number,
    parseErrors: ImportIssue[],
    corruptLinePolicy: SourceDefinition['corruptLinePolicy'] = 'error',
): JsonObject | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(line);
    } catch (error) {
        if (corruptLinePolicy !== 'skip') {
            parseErrors.push({
                sourceFile,
                sourceLine,
                reason: error instanceof Error ? error.message : 'Invalid JSON',
            });
        }
        return undefined;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        if (corruptLinePolicy !== 'skip') {
            parseErrors.push({ sourceFile, sourceLine, reason: 'JSONL row must be an object' });
        }
        return undefined;
    }
    return parsed as JsonObject;
}

function splitRawRecord(
    definition: SourceDefinition,
    raw: JsonObject,
    context: TransformContext,
): readonly SplitRecord[] {
    const targetTable = targetTableFor(definition.targetTable);
    if (definition.splitConfig.mode === 'one-to-one') {
        return [{ targetTable, raw }];
    }
    if (definition.splitConfig.mode === 'custom') {
        const config = definition.splitConfig;
        const configTable = config.targetTable !== undefined ? targetTableFor(config.targetTable) : undefined;
        return config.split(raw, context).map((entry) => {
            // Normalize: SplitEntry has a `record` property, bare object is the record itself.
            const hasTargetTable =
                'targetTable' in entry && typeof (entry as { targetTable: unknown }).targetTable === 'string';
            const record = hasTargetTable ? (entry as { record: JsonObject }).record : (entry as JsonObject);
            const entryTable = hasTargetTable ? (entry as { targetTable?: string }).targetTable : undefined;
            // Resolution order: entry → splitConfig → definition
            const table = entryTable ?? configTable ?? targetTable;
            return { targetTable: targetTableFor(table), raw: record };
        });
    }

    const config = definition.splitConfig;
    const nested = raw[config.field];
    if (!Array.isArray(nested)) {
        return [{ targetTable, raw }];
    }
    return nested
        .filter((entry): entry is JsonObject => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
            targetTable: targetTableFor(config.targetTable ?? definition.targetTable),
            raw: { ...raw, ...entry },
        }));
}

function normalizeRecord(definition: SourceDefinition, raw: JsonObject, context: TransformContext): JsonObject {
    const normalized: JsonObject = {};
    for (const [rawKey, targetKey] of Object.entries(definition.fieldMap)) {
        if (rawKey in raw) normalized[targetKey] = raw[rawKey];
    }
    for (const [targetKey, transform] of Object.entries(definition.fieldTransforms)) {
        normalized[targetKey] = transform(normalized[targetKey], raw, context);
    }
    normalized.source = context.source;
    normalized.source_file = context.sourceFile;
    normalized.source_line = context.sourceLine;
    normalized.split_index = context.splitIndex;
    return normalized;
}

async function discoverFiles(
    definition: SourceDefinition,
    roots: readonly string[] | undefined,
    files: readonly string[] | undefined,
    fileSystem: FileSystem,
    paths: RuntimePaths | undefined,
): Promise<readonly string[]> {
    if (files !== undefined && files.length > 0) {
        return files
            .map((file) => resolvePath(file))
            .map((file) => normalizeSourceFilePath(file, fileSystem))
            .sort();
    }

    // Root resolution splits by provenance (ADR-023 A1 / task 0042):
    //  - explicit caller-supplied `roots` → cwd semantics: resolve against `paths.cwd` when
    //    injected, else ambient cwd (the pre-seam behaviour — R4 additive-only).
    //  - registry `defaultRoots` → home-relative: resolve against `paths.home`.
    //    Previously both kinds anchored to ambient cwd, so a cwd ≠ $HOME silently skipped every
    //    registry source because the home-relative paths never existed relative to cwd.
    const ambient = paths ?? ambientRuntimePaths();
    // deepseek (task 0067 R1): $DSH_HOME replaces the `~/.dsh` storage root when set;
    // session-persistence-jsonl mounts its sessions under `<root>/sessions`.
    const dshHome = definition.source === 'deepseek' ? nonEmptyString(getProcessEnv().DSH_HOME) : undefined;
    const defaultRoots = dshHome !== undefined ? [`${dshHome}/sessions`] : (definition.defaultRoots ?? []);
    const resolvedRoots =
        roots !== undefined
            ? roots.map((root) => resolvePath(ambient.cwd, root))
            : defaultRoots.map((root) => resolvePath(ambient.home, root));
    const found = new Set<string>();
    for (const root of resolvedRoots) {
        if (!(await fileSystem.exists(root))) continue;
        const stat = await fileSystem.stat(root);
        if (stat === null) continue;
        if (stat.isFile()) {
            if (matchesPattern(root, definition.filePatterns)) found.add(normalizeSourceFilePath(root, fileSystem));
            continue;
        }
        for (const file of await walkDir(root, fileSystem)) {
            if (matchesPattern(file, definition.filePatterns)) found.add(normalizeSourceFilePath(file, fileSystem));
        }
    }
    return [...found].sort();
}

/**
 * Normalize a discovered source file path to its canonical real-path identity.
 *
 * WHY: the same physical session file is reachable via a symlinked path and via its
 * real path (every agent history dir under `$HOME` is a symlink into the dotfiles
 * tree here). Without normalization, the checkpoint, ledger, and record_hash keys
 * diverge, yielding duplicate checkpoint rows and silent full-corpus re-imports.
 * `realPath` is optional on `FileSystem`: injected and in-memory test doubles may
 * omit it, and a path that does not exist on disk has no realpath. Fall back to the
 * original path in either case — never throw, never bypass the injected FileSystem.
 */
function normalizeSourceFilePath(path: string, fileSystem: FileSystem): string {
    if (!fileSystem.realPath) return path;
    try {
        return fileSystem.realPath(path);
    } catch {
        return path;
    }
}

function matchesPattern(path: string, patterns: readonly string[]): boolean {
    return patterns.some((pattern) => {
        if (pattern === '*.jsonl') return path.endsWith('.jsonl');
        if (pattern === '*.json') return path.endsWith('.json');
        return path.endsWith(pattern.replace(/^\*/, ''));
    });
}

/** First non-empty string among values (task 0067: $DSH_HOME env override). */
function nonEmptyString(...values: readonly unknown[]): string | undefined {
    for (const value of values) {
        if (typeof value === 'string' && value.length > 0) return value;
    }
    return undefined;
}

/**
 * Stat a file for its identity, returning null on any failure (missing file, stat unsupported).
 * 0675 R2: the short-circuit fails OPEN — any null falls through to the normal read path.
 */
async function safeStat(fileSystem: FileSystem, file: string): Promise<{ size: number; mtimeMs: number } | null> {
    try {
        const stat = await fileSystem.stat(file);
        return stat === null ? null : { size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
        return null;
    }
}

/** Split an in-memory payload into terminated/unterminated lines. */
function* splitTerminated(content: string): Generator<ReadStreamLine> {
    const lines = content.split(/\r?\n/);
    // A trailing separator's final '' is a split artifact, not a line — drop it so
    // line numbers and checkpoints match the streamed branch, which never yields it.
    // A trailing BLANK line (content ends with "\n\n") keeps one real empty entry.
    let allTerminated = false;
    if (lines.length > 0 && lines[lines.length - 1] === '') {
        lines.pop();
        allTerminated = true; // content ended with a newline: every line was terminated
    }
    for (let i = 0; i < lines.length; i += 1) {
        const text = lines[i];
        if (text === undefined) continue;
        yield { text, terminated: allTerminated || i < lines.length - 1 };
    }
}

/**
 * Yield lines from a file, streaming when the FileSystem supports it.
 *
 * WHY: large JSONL history files (100MB+) must not be loaded into memory all at
 * once. When `fileSystem.readFileStream` is available, lines are streamed from
 * disk in chunks. Otherwise, falls back to `readFile` + `split` — same behavior
 * as before, preserving parity for stubs like CF Workers.
 *
 * Both branches report exact newline termination (ADR-021 parity): the stream
 * contract yields `{ text, terminated }` and the in-memory split derives it
 * from the trailing separator.
 */
async function* readLines(fileSystem: FileSystem, file: string): AsyncGenerator<ReadStreamLine> {
    if (file.endsWith('.jsonl.zstd')) {
        // task 0067: checksummed Zstandard session logs decompress through the
        // system zstd CLI before line parsing; the same errors/checkpointing apply
        // to the decompressed line stream.
        const decompressed = await zstdDecompress(file);
        yield* splitTerminated(decompressed);
        return;
    }
    if (fileSystem.readFileStream) {
        yield* fileSystem.readFileStream(file);
        return;
    }
    const content = await fileSystem.readFile(file);
    yield* splitTerminated(content);
}
