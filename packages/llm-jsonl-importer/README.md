# @gobing-ai/ts-llm-jsonl-importer

Generic JSONL import pipeline for AI-agent history-style files: discover files, parse rows, normalize source fields, redact sensitive values, deduplicate by ledger hash, and persist ETL rows.

## What It Provides

`ts-llm-jsonl-importer` is a common JSONL importer. It is intentionally not a conversation-history domain model. Built-in source definitions cover common agent file shapes, but downstream systems consume normalized ETL rows and ledger metadata.

| Export | Purpose |
| -------- | --------- |
| `runJsonlImport()` | Runs discovery, parsing, validation, redaction, dedupe, and persistence. Accepts a built-in source string **or** a custom `SourceDefinition`. |
| `applyHistoryImportSchema()` | Installs importer-owned checkpoint, ledger, and typed contract tables |
| `SOURCE_DEFINITIONS` | Built-in source definitions |
| `getSourceDefinition()` | Returns one built-in definition by key (throws `HistoryImportError` for unknown keys) |
| `resolveSourceDefinition()` | Resolves a `string \| SourceDefinition` into a validated definition |
| `validateSourceDefinition()` | Validates a custom definition (target-table names, required fields) before pipeline entry |
| `VALID_TABLE_NAME` | Regex governing every importer-owned ETL table name |
| `redactRecord()` / `redactValue()` | Applies redaction rules before persistence |
| `sha256()` / `stableJson()` | Stable hash helpers used by the ledger |
| `HISTORY_IMPORT_SCHEMA_SQL` | SQL schema string for explicit migration flows |

Built-in source keys are `claude`, `codex`, `gemini`, `pi`, `opencode`, `antigravity`, `openclaw`, `omp`, `grok`, `agy`, and `deepseek`. The `agy` source scans `~/.gemini/antigravity-cli`, covering both `history.jsonl` and `brain/**` transcripts; conversation `.db` stores under `conversations/` are not imported. Model and token usage come from `transcript.jsonl` only, because agy repeats each step in `transcript_full.jsonl` and `chunks/**`.

The `deepseek` source scans `$DSH_HOME/sessions` (falling back to `~/.dsh/sessions`) for `session-<uuid>/` directories containing `session.v3.jsonl` or `session.v4.jsonl`, including their `.zstd` variants. Compressed session logs require `zstd` on `PATH`. The importer keeps the session header as a `meta` row and maps `user/message` and `assistant/message` events to message rows. An assistant message's `tool-call` blocks produce linked tool-call rows with an argument digest and `unknown` outcome. Other event types and torn final lines are skipped.

## Installation

```bash
bun add @gobing-ai/ts-llm-jsonl-importer @gobing-ai/ts-db
```

The importer expects a `DbAdapter`-compatible object from `@gobing-ai/ts-db`.

## Basic Import

```ts
import { createDbAdapter } from '@gobing-ai/ts-db';
import { runJsonlImport } from '@gobing-ai/ts-llm-jsonl-importer';

const db = await createDbAdapter({ driver: 'bun-sqlite', url: './history-import.db' });

const result = await runJsonlImport('codex', {
    db,
    roots: ['./agent-history'],
    mode: 'incremental',
});

result.importedRecords;
result.skippedDuplicates;
```

`runJsonlImport()` applies the package-owned schema automatically before processing. Use `applyHistoryImportSchema(db)` directly when your application has an explicit migration step.

## Import Modes

| Mode | Behavior |
| ------ | ---------- |
| `incremental` | Reads each file from the last imported line checkpoint; a file whose `(source_size, source_mtime_ms)` identity still matches is skipped without being read |
| `full` | Clears checkpoints for selected files, scans all lines, and still deduplicates by ledger hash |
| `force-file` | Scans selected files without using the checkpoint, while preserving ledger-based duplicate protection |

All modes preserve parse and validation issues in the returned `ImportResult`; malformed rows are not inserted.

An incremental run stamps the file identity once it has read a file to EOF, including a row whose
stored identity is `NULL` — that is the state a pre-migration checkpoint, or a run killed mid-file,
leaves behind. Without the stamp such a row keeps re-reading its whole file on every run; the stamp
is what arms the skip on the next one. Line-only checkpoint writes never clear a stored identity, so
an interrupted run cannot degrade a row that already had one.
The stamped identity is the one observed before the read, so a line a live producer appends
mid-read changes it and the next run imports that line from the checkpoint.

## Streaming

For uncompressed JSONL, the importer uses `FileSystem.readFileStream` when available (ADR-021), reading
one line at a time — **O(line) memory** for the line-reading component, so multi-MB or multi-GB history
files need no full-text buffer. Behavior is identical to the previous `readFile` + split approach (same
`source_line` values, same `ImportResult`).

Two paths buffer the complete text before line splitting, so their memory scales with the **decompressed
or file size** rather than the line count:

- `*.jsonl.zstd` files (the `deepseek` source) are decompressed whole through the system `zstd` CLI
  before splitting.
- When `readFileStream` is unavailable (e.g. Cloudflare Workers), the importer falls back to
  `readFile` + split transparently.

The `O(line)` bound describes the line reader only — registry discovery, checkpoint maps, and ledger
batches are outside that claim.

## Cancellation

Both entry points accept a cooperative `signal` (`AbortSignal`, [Spur feature A21](https://github.com/gobing-ai/spur/blob/main/docs/features/A21_reusable-execution-deadlines-and-unlimited-jobs.md) / [Spur ADR-112](https://github.com/gobing-ai/spur/blob/main/docs/00_ADR.md)):

```ts
const controller = new AbortController();
const resultPromise = runJsonlImport('codex', {
    db,
    roots: ['./agent-history'],
    mode: 'incremental',
    signal: controller.signal,
});
controller.abort(); // cancel from a watchdog, shutdown hook, or deadline
```

Cancellation is cooperative: the signal is checked at safe boundaries — before schema and
checkpoint writes, before each source file, and between bounded batches — never inside a
transaction. A batch already in flight settles first (its record, ledger, and checkpoint writes
commit atomically), then the run rejects with `ImportCancelledError` (a `HistoryImportError`).
No invocation-owned write happens after settlement, and incremental resume continues from the
last committed checkpoint; a cancelled mid-file run never arms the file-identity short-circuit.
`runOpenCodeImport` discards queued-but-unissued operations when cancelled, so the OpenCode
store stays authoritative for the next run. A cancellation cannot interrupt a synchronous SQLite
call mid-flight — the containing process remains the hard fallback for blocking work. Omitting
`signal` preserves existing behavior.

## Import Specific Files

```ts
const result = await runJsonlImport('pi', {
    db,
    files: ['/tmp/session-1.jsonl', '/tmp/session-2.jsonl'],
    mode: 'full',
    now: () => new Date(),
});
```

When `files` is provided, roots are ignored. When roots are provided, the importer walks each root and selects files matching the source definition's patterns.

## Redaction

Redaction runs before hashing and persistence, so the ledger hash represents the persisted redacted payload.

```ts
import { DEFAULT_REDACTION_RULES, runJsonlImport } from '@gobing-ai/ts-llm-jsonl-importer';

await runJsonlImport('openclaw', {
    db,
    roots: ['./history'],
    redactionRules: [
        ...DEFAULT_REDACTION_RULES,
        { name: 'account-id', pattern: /acct_[a-z0-9]+/gi, replacement: '[REDACTED:account]' },
    ],
});
```

Rules are applied recursively to string fields in the normalized record.

## Result Shape

```ts
interface ImportResult {
    source: string;
    mode: 'incremental' | 'full' | 'force-file';
    scannedFiles: number;
    processedLines: number;
    importedRecords: number;
    skippedDuplicates: number;
    parseErrors: ImportIssue[];
    validationErrors: ImportIssue[];
    checkpointUpdates: number;
}
```

Use `parseErrors` for invalid JSON or non-object rows. Use `validationErrors` for source rows that parse but fail the source definition schema.

## Stored Tables

The schema contains:

| Table | Purpose |
| ------- | --------- |
| `history_import_checkpoint` | Per-source/per-file last imported line |
| `history_import_ledger` | Stable hash ledger for dedupe and provenance |
| `history_message` | Typed normalized messages from built-in forensic mappers |
| `history_tool_call` | Typed normalized tool calls from built-in forensic mappers |
| `history_etl_<source>` | Redacted payloads for generic/custom definitions; created only after an accepted row targets one |

Generic ETL tables store normalized payload JSON plus source file, source line, split index, hash, and timestamps.
Schema setup, empty scans, validation failures, and dry runs do not create empty ETL tables.
Claude tool results copy native `toolUseResult.durationMs` or `durationSeconds` into `duration_ms`; absent timing
stays `NULL` and is never inferred from message timestamps.

## Split Records

A source can split one JSONL row into several typed or generic records. Built-in source mappers normalize supported records into `history_message` and `history_tool_call`; custom definitions may target a generic ETL table.

```ts
const result = await runJsonlImport('pi', { db, files: ['session.jsonl'], mode: 'full' });
```

Downstream consumers should treat `source_file`, `source_line`, and `split_index` as the stable provenance tuple.

## Custom Source Definitions

Beyond the built-in source keys, `runJsonlImport()` accepts a fully-specified `SourceDefinition`
for any custom agent history format. Unknown strings throw `HistoryImportError`; custom definitions
are validated before any I/O (target-table names must match `VALID_TABLE_NAME` = `/^history_[a-z_]+$/`,
covering `history_etl_*` blob tables and the typed `history_message` / `history_tool_call` tables,
and required fields must be present).

```ts
import { z } from 'zod';
import { createDbAdapter } from '@gobing-ai/ts-db';
import { runJsonlImport, type SourceDefinition } from '@gobing-ai/ts-llm-jsonl-importer';

const acme: SourceDefinition = {
    source: 'acme',
    displayName: 'Acme Assistant',
    defaultRoots: ['.acme'],
    filePatterns: ['*.jsonl'],
    targetTable: 'history_etl_acme',
    splitConfig: { mode: 'one-to-one' },
    fieldMap: { id: 'source_record_id', timestamp: 'created_at', content: 'content' },
    fieldTransforms: {},
    schema: z.object({
        source_record_id: z.string().min(1),
        created_at: z.string().min(1),
        content: z.string().min(1),
    }),
};

const db = await createDbAdapter({ driver: 'bun-sqlite', url: './history.db' });
const result = await runJsonlImport(acme, { db, roots: ['~/.acme'], mode: 'incremental' });
```

The custom `source` name flows through checkpoints, the ledger, and `ImportResult.source` exactly
like a built-in key. The importer creates the target ETL table on demand if it does not exist
(idempotent `CREATE TABLE IF NOT EXISTS`), so built-in tables are unaffected.

## Skill-Call Capability Facts (E93)

`history_skill_call` classifies every observed skill invocation with four nullable facts plus a
stable identity:

- `invocation_id` — content-hash identity over `(source, session, kind, id, ordinal, file, line)`;
  correlated representations of one invocation (e.g. a codex `$skill` marker plus its companion
  `<skill>` block) share one id.
- `capability_kind` — `skill`, `command`, or `subagent` — where the invocation's target artifact
  was resolved to (native classification first, then a unique supplied origin; `NULL` when unknown).
- `origin_identity` — the origin index identity for the resolved artifact.
- `evidence_kind` — `load` (skill observed executing/loaded), `request` (command spelled by the
  user), or `delegation` (agent-to-agent subagent dispatch).
- `status` — `unknown` until a paired tool result rides the row (`ok`/`error`) or the harness
  wrapper itself is the verified injection.

Capability classification never infers from name spelling alone: a `$sp-dev-run` marker without a
matching command record or skill block classifies as unknown. Pass a verified origin index to make
resolved origins part of the import contract (invalid entries reject the run before any write):

```ts
const result = await runJsonlImport('codex', {
    db,
    files,
    mode: 'incremental',
    capabilityOrigins: [
        {
            source: 'codex',
            skillName: 'sp:dev-run',
            skillPath: '/skills/sp-dev-run/SKILL.md',
            artifactDigest: sha256Text(body.trim()),
            capabilityKind: 'skill',
            originIdentity: 'sp/src/skills/dev-run',
        },
    ],
});
```

Digest mismatches and conflicting origin entries never cause a silent guess: the row classifies as
unknown and the run reports a bounded, deduplicated validation finding. Shell reads of `SKILL.md`
files (`cat`, `sed -n '<range>p'`) inside tool payloads — including nested
`tools.exec_command({cmd: ...})` literals — surface as implicit loads. Results may arrive in a later
incremental run; pairing falls back to the database and upgrades the existing row in place.

## Boundary Notes

- This package imports JSONL files and writes importer-owned tables; it does not model conversations, turns, tool calls, or analytics semantics.
- Source definitions are the normalization boundary. Downstream applications own domain-specific interpretation of ETL rows.
- The importer never stores raw malformed rows. Parse and validation failures are reported in memory through `ImportResult`.
