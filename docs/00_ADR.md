---
name: Architecture Decision Records
doc: 00_ADR
owns: WHY — which cross-cutting decision was made, and the one-line reason
authority: authoritative
version: 1.7.0
owner: Robin Min
updated_at: 2026-10-21
read_before: any structural change
edit_rules: 99 §6.1
sync: [T1, T2]
---

# 00 ADR — ts-libs

Architecture and release decisions for this monorepo. New cross-cutting decisions are appended as
`ADR-NNN`; maintenance follows `docs/99_PROJECT_CONSTITUTION.md` §6.1.

---

## ADR-001: Bun-Workspace Monorepo of Independently Published Packages

**Status:** Accepted · **Date:** 2026-05-31

One Bun workspace (`"workspaces": ["packages/*"]`); each `@gobing-ai/ts-*` package publishes
independently to npm but is **versioned in lockstep** (every release bumps all manifests to the same
version). Bun is runtime/package-manager/test-runner, Biome is lint/format, per-package `tsc` is the type gate.

---

## ADR-002: Internal Dependencies Use the `workspace:*` Protocol

**Status:** Accepted · **Date:** 2026-05-31

Every internal `@gobing-ai/ts-*` dependency declares `"workspace:*"` — **never a hand-written version
range** — so dependency ranges can't drift; `bump-ver` only touches the `version` field.

---

## ADR-003: Resolve `workspace:*` to a Caret Range at Publish Time

**Status:** Accepted · **Date:** 2026-05-31

The publish step (`scripts/lib/release-commands.ts` + `scripts/lib/workspace-deps.ts`) rewrites each
`workspace:*` to `^<sibling-version>` in the on-disk manifest before `npm publish`, then restores it —
**fail-closed**: any surviving `workspace:` range refuses the publish. Preserve substitution + the
fail-closed guard in any release-flow change.

---

## ADR-004: TypeScript Path Aliases Resolve Cross-Package Imports to Source

**Status:** Accepted · **Date:** 2026-05-31

Every package importing a sibling declares a `compilerOptions.paths` entry mapping `@gobing-ai/ts-<pkg>` →
`../<pkg>/src/index`, so `tsc` typechecks against live source — **complementary to**, not a replacement
for, the `workspace:*` dependency (refined by **ADR-012**: `dependencies` = direct imports, `paths` =
transitive source closure).

---

## ADR-005: `@gobing-ai/ts-db` Is a Drizzle-Free Facade

**Status:** Accepted · **Date:** 2026-05-31

`ts-db` is a complete facade — public surface is `createDbAdapter` + `BaseDao` + `EntityDao` (schema
helpers behind `@gobing-ai/ts-db/schema`, ADR-007); **no package other than `ts-db` may import
`drizzle-orm`**, enforced by the `db-boundaries` spur rule. `drizzle-zod`/`zod` are optional peers.

### ADR-005 Addendum — Main Barrel Does Not Statically Export Adapter Classes (2026-08-12, task 0060 C1)

**Status:** Accepted

The main barrel `@gobing-ai/ts-db` must not statically value-export adapter implementation classes.
`D1Adapter` pulls in `drizzle-orm/d1` at import time, so `import { D1Adapter } from '@gobing-ai/ts-db'`
loaded the Cloudflare D1 dialect in every consumer even when they never touched D1. Adapter classes live
on their dedicated subpaths only: `D1Adapter` is exported from `@gobing-ai/ts-db/d1`. Consumers use
`createDbAdapter({ driver: 'd1', binding })` (which dynamic-imports the adapter) or the subpath.
`InternalDb` stays a type-only / `@internal` re-export.

---

## ADR-006: Quality Gates Are Enforced, Not Advisory

**Status:** Accepted · **Date:** 2026-05-31

`bun run spur-check` is the canonical gate (Biome + per-package `tsc` + `spur` pre-check + `bun test`
coverage + `spur` post-check, all `--fail-on warning`); architectural invariants live as spur rules under
`.spur/rules/` and must stay green. New cross-cutting invariants are added as rules, not review habits.

**Amendment (2026-10-12, feature F1).** The post-check stage also runs `bun run verify-rule-fixtures`
(every declared rule fixture asserted through the real engine and evaluators), so a fixture that no
longer fires fails the canonical gate. Why: a rule gate whose own examples rot is unenforced.
**Detail:** `docs/03_ARCHITECTURE.md` § rule-engine; `.spur/rules/fixtures/`.

---

## ADR-007: `defineTable` Is the Single Source of Truth — One Table → DDL + Zod

**Status:** Accepted · **Date:** 2026-06-01 · **Targets:** `@gobing-ai/ts-db/schema`

A Drizzle table object is the single source of truth: `defineTable(name, columns)` →
`{ table, insertSchema, selectSchema, createTableSql }` (DDL generated at runtime via `getTableConfig`,
zod via `drizzle-zod`), no hand-written `CREATE TABLE` beside a Drizzle table (enforced by
`no-hand-written-ddl-for-drizzle-tables`). The surface moves to the `@gobing-ai/ts-db/schema` subpath so
`drizzle-zod`/`zod` optionality is structural (main barrel imports neither).

---

## ADR-008: Runtime Selection Is the `getFs()` Global Swap, Not a `RuntimeFactory` — **SUPERSEDED by ADR-011**

**Status:** Superseded · **Date:** 2026-06-02 · **Superseded by:** ADR-011 · **Targets:** `@gobing-ai/ts-runtime`

Originally kept the `setFileSystem`/`getFs()` global swap and removed the unused `RuntimeFactory`.
**Superseded by ADR-011**, which reintroduced the factory pattern with real implementations and deprecated
the global swap.

---

## ADR-009: `ts-infra` Telemetry Instruments Against the Global Provider; Export Is an Opt-In Subpath

**Status:** Accepted · **Date:** 2026-06-02 · **Targets:** `@gobing-ai/ts-infra`

`@gobing-ai/ts-infra` core **only instruments** against the globally-registered OTel provider (no-op when
none); `initTelemetry` registers no provider. Export is opt-in via `@gobing-ai/ts-infra/otel-node`, and the
OTLP SDK/exporter packages are optional peers the main barrel never imports.

### ADR-009 Addendum — Global Provider Default, Injectable Telemetry Ports Allowed (2026-06-05)

Refined, not reversed: the global provider stays the default, but core instrumentation helpers may also
accept **optional structural telemetry ports** (`TracerPort`/`MeterPort`) for isolated/embedded use —
exporter ownership still stays outside the core (behind `/otel-*` subpaths, ADR-014).

---

## ADR-010: Shared Plugin Mechanism Lives in `ts-runtime`; Engine Concepts Stay Separate

**Status:** Accepted · **Date:** 2026-06-03 · **Targets:** `@gobing-ai/ts-runtime`, `@gobing-ai/ts-rule-engine`, `@gobing-ai/ts-dual-workflow-engine`

Share the **mechanism, not the concepts**: a domain-agnostic capability registry + trust-gated extension
loader lives in `@gobing-ai/ts-runtime`, exported from `@gobing-ai/ts-runtime/extension` *(originally
`/plugin`; renamed 2026-06-08 — see ADR-016)*; each engine keeps its own kinds, schemas, error
types, and override semantics. Key invariants: the core never imports an engine; the trust gate is
fail-closed (throws before any `import()` when `allowExtensions !== true`); `assertRelativeExtensionPath`
guards path traversal at load time. A driver registry, shell-action trust model, and shared template engine
are explicitly deferred.

---

## ADR-011: Runtime Factory Pattern + Path Utility Consolidation + Runtime Boundary Rules

**Status:** Accepted · **Date:** 2026-06-04 · **Targets:** `@gobing-ai/ts-runtime`, `.spur/rules/`

Reintroduce `loadRuntimeFactory()` (auto-detecting `nodeBunFactory`/`cloudflareWorkersFactory`); collapse
the split file-system/process interfaces into a single union-return `FileSystem` + one `ProcessExecutor`
(old surfaces `@deprecated`); add runtime-portable path utilities; and enforce platform-API containment via
`.spur/rules/typescript/runtime-boundaries.yaml` (`no-direct-node-path`/`-url`/`-os`/`-bun-platform`/`-process-exit`).

### ADR-011 Addendum — Canonical Runtime Surface and Standard Context Services (2026-06-05)

The canonical root-exported `FileSystem` is the union-return interface from `file-system.ts` (`fs.ts` is
compatibility-only); `RuntimeContext` standard services are `config`, `fileSystem`, and `processExecutor`
when `capabilities.hasProcessExecution === true`. New code prefers `createRuntimeContextFromFactory()` over `getFs()`.

### ADR-011 Addendum — Runtime Boundary Is Default Ownership, Not an Adapter Ban (2026-06-05)

`ts-runtime` is the **default** owner of raw platform primitives; `ts-infra` core stays platform-neutral,
but platform-specific infra adapters are allowed as **opt-in subpaths** (e.g. `/otel-node`,
`/scheduler-node`) that the main barrel never statically imports. `.spur/rules/` distinguishes core from
sanctioned subpaths rather than banning adapters.

---

## ADR-012: `dependencies` Track Direct Imports; `paths` Track the Transitive Source Closure

**Status:** Accepted · **Date:** 2026-06-04 · **Targets:** every `@gobing-ai/ts-*` package · **Refines:** ADR-002, ADR-004

`dependencies` = a package's **direct** `@gobing-ai/ts-*` imports only (a declared dep no `src/**` line
imports is removed); `tsconfig` `paths` = the **full transitive source closure** `tsc` needs. The two
overlap but are not equal — ADR-004's "stay in sync" means only "never drop a direct dependency for a path
alias."

### ADR-012 Addendum — Optional peerDependency for Cycle-Forced Sibling Imports (2026-07-10)

The rule "`dependencies` = direct imports" gains one carve-out: **a literal dynamic `import()` of a sibling
package that would create a manifest cycle as a regular `dependencies` entry is declared as an optional
`peerDependencies` entry (with `peerDependenciesMeta.<pkg>.optional: true`), and the `tsconfig` `paths`
entry still tracks it for the source closure.** A regular `dependencies` entry would ship the cycle to npm
and force-install the sibling (plus its peer set) on every consumer, including those who never call the
code path; an optional peer is metadata-only, cycle-tolerant, and auto-installs for nobody.

Canonical instance: `@gobing-ai/ts-runtime` → `@gobing-ai/ts-db` via the literal
`await import('@gobing-ai/ts-db')` in `nodeBunFactory.createDbAdapter` (`packages/runtime/src/runtime-node-bun.ts`).
`ts-db` depends on `ts-runtime`, so a regular dep cycles; the literal specifier (required so Bun `--compile`
can bundle it) makes the import bundler-visible and thus "direct" under ADR-012's plain reading — this
addendum sanctions the optional-peer form as the cycle-safe equivalent. The `devDependencies` entry is
retained so in-repo tests/typecheck resolve the package; both fields carry `workspace:*` (publish-time
resolution under ADR-003 covers `peerDependencies` — `scripts/lib/workspace-deps.ts` `DEP_FIELDS`).

---

## ADR-013: Workflow Run Lifecycle Is a Deep Module Built on `ts-infra` Observability

**Status:** Accepted · **Date:** 2026-06-04 · **Targets:** `@gobing-ai/ts-dual-workflow-engine`

Run identity, the persistence sequence, and observability are consolidated into one deep module
(`RunLifecycle`, `src/run-lifecycle.ts`) that both drivers call into while keeping their distinct dialect
control loops; the engine consumes `ts-infra` for logs + OTel traces (global provider, ADR-009). ADR-006 §7's
still-deferred item is narrowed to *driver-dispatch abstraction* only — lifecycle sharing is permitted.

### ADR-013 Addendum — Error Policy Alignment (2026-06-04)

Shared severity vocabulary + config-default→runtime-override pattern, but distinct policy verbs:
rule-engine uses `stopOnFirst` (traversal control, default exhaustive); workflow-engine uses `onError`
(`'fail'` default / `'continue'`). No shared code between the engines.

### ADR-013 Addendum — Engine EventBus Observability Layer (2026-06-04)

Three distinct, additive observability layers: **logs** (`getLogger`), **traces** (`traceAsync`), and
**events** (`EventBus`, injected via `options.events?`). Each engine owns its event map with a prefixed
namespace (`rule.` / `workflow.`); omitting `events` leaves the default path unchanged.

### ADR-013 Addendum — Observability Layering: Injected EventBus vs Structural Port (2026-06-04)

Selection rule: a package that can import `EventBus` from `ts-infra` without a cycle **injects it
directly** (above `ts-infra`); a package at or below `ts-infra` emits through a zero-dependency
**structural port** (`ProcessEventSink`, `TracerPort`) that a higher layer adapts. Ports default to no-ops.

---

## ADR-014: `ts-infra` Core/Adapter Boundary

**Status:** Accepted · **Date:** 2026-06-05 · **Targets:** `@gobing-ai/ts-infra`

The `@gobing-ai/ts-infra` core barrel stays portable and dependency-light (contracts + runtime-neutral
primitives); storage-/runtime-/exporter-backed implementations live behind opt-in subpaths
(`/job-queue-db`, `/otel-node`, `/scheduler-node`, …) that the main barrel **never statically imports as
values**. Adapter-only dependencies are optional peers; event maps are owned by the package that owns the behavior.

---

## ADR-015: Bare `PluginHost` + `Plugin` Lifecycle Core in `ts-infra`

**Status:** Accepted · **Date:** 2026-06-08 · **Targets:** `@gobing-ai/ts-infra`

Add a bare `PluginHost` + `Plugin` lifecycle core (`name`/`version` + `onLoad`/`onUnload`/`onStart`/`onStop`,
insertion-ordered, fail-fast `loadAll`, fail-soft reverse-order `stopAll`/`unloadAll`) to the portable
`application` subpath and integrate it into `runApplication`; zero-cost when no plugins are provided.
Capability registries, trust ladder, and manifest schema are deferred.

---

## ADR-016: Rename `ts-runtime/plugin` Subpath → `ts-runtime/extension`

**Status:** Accepted · **Date:** 2026-06-08 · **Targets:** `@gobing-ai/ts-runtime` · **Amends:** ADR-010

Rename the ADR-010 shared-core subpath `@gobing-ai/ts-runtime/plugin` → `@gobing-ai/ts-runtime/extension`
(dirs `src/plugin/`+`src/plugin.ts` → `src/extension/`+`src/extension.ts`; public symbols unchanged) to
disambiguate from the unrelated `ts-infra` application-lifecycle `PluginHost` (ADR-015). In-repo only —
spur-new consumes no such subpath.

---

## ADR-017: Infra Services as Built-In Plugins on the `runApplication` Lifecycle

**Status:** Superseded by ADR-018 (which completed the migration) · **Date:** 2026-06-08 · **Targets:** `@gobing-ai/ts-infra`

Migrate `runApplication`'s service init/shutdown onto the ADR-015 `Plugin` lifecycle (logger, telemetry,
scheduler, and the user `start` callback become built-in plugins; A→Z init / Z→A shutdown from registration
order), and add additive `failFast?: boolean` to `Plugin` (`startAll` rethrows for `failFast` plugins;
`loadAll` always fail-fast, `stopAll`/`unloadAll` always fail-soft). Left user-stop + DB-close inline
pending a stop-reason mechanism — completed in ADR-018.

---

## ADR-018: Plugin Migration Completion — Reason-Carrying Teardown + Caller-Owned DB

**Status:** Accepted · **Date:** 2026-06-08 · **Targets:** `@gobing-ai/ts-infra` · **Completes:** ADR-017

Thread an optional runtime-neutral `reason?: string` through teardown (`onStop`/`onUnload`/`stopAll`/`unloadAll`),
making user-stop and the Node-owned services (telemetry, DB) plugins and collapsing `performShutdown` to
`stopAll(reason) → unloadAll(reason)`. **Behavior change:** the portable layer no longer closes a
caller-injected `services.db` (caller-owned rule — *close what you create, never what you were handed*);
only bootstrap-created adapters (Node subpath) are closed via a `dbPlugin`.

---

## ADR-019: Deprecated FileSystem Surface Removal — Single Canonical `FileSystem` Interface

**Status:** Accepted · **Date:** 2026-06-20 · **Targets:** `@gobing-ai/ts-runtime` · **Amends:** ADR-011

Deleted the deprecated `FileSystem`/`SyncFileSystem` interfaces, `NodeFileSystem`/`NodeSyncFileSystem`/
`CloudflareFileSystem` classes, `getFs()`/`setFileSystem()` singletons, and `ensureDirForFileSync()` from
`packages/runtime/src/fs.ts`. The canonical `FileSystem` interface (union-return, from `file-system.ts`)
and `createNodeFileSystem()`/`createCfFileSystem()` factories are the only filesystem surface.
Utility functions (`walkDir`, `readJsonFile`, `atomicWriteFile`, etc.) now accept the canonical
`FileSystem` and default to `createNodeFileSystem()`. `RuleEngineOptions.fileSystem?: FileSystem` (and
`RuleContext.fileSystem`) provides a testable DI seam for the rule engine. **Breaking change:**
deprecated runtime exports removed; consumers must migrate to `createNodeFileSystem()`.

## ADR-020: Atomic Workflow Transition Persistence

**Status:** Accepted · **Date:** 2026-07-10 · **Targets:** `@gobing-ai/ts-db`, `@gobing-ai/ts-dual-workflow-engine`

Added `DbAdapter.batch()` (BunSqlite via `db.transaction`, D1 via `batch()`) and
`WorkflowPersistenceAdapter.commitTransition()` so the transition record, state snapshot, and phase write
commit in a single atomic DB batch — eliminating partial-state windows when the process fails between
`saveTransition()` and `saveWorkflowState()`. `RunLifecycle.commitHop` wraps all three writes; the three
commit sites (`service.ts`, `state-machine.ts`, `transition-flow.ts`) use it for every persisted transition.

---

## ADR-021: Streaming JSONL Importer

**Status:** Accepted · **Date:** 2026-07-10 · **Targets:** `@gobing-ai/ts-runtime`, `@gobing-ai/ts-llm-jsonl-importer`

Added `FileSystem.readFileStream()` to the canonical interface (`createReadStream` from `node:fs` on Node/Bun,
`undefined` on Cloudflare). `ts-llm-jsonl-importer` switches to a streaming async-generator line reader that
yields one line at a time, falling back to `readFile().split()` when `readFileStream` is unavailable — avoiding
full-file buffering for multi-GB LLM history files while preserving checkpoint semantics.

---

## ADR-022: Symlink-Safe Extension Confinement

**Status:** Accepted · **Date:** 2026-07-10 · **Targets:** `@gobing-ai/ts-runtime` · **Amends:** ADR-010

Added `realPath` option to `LoadExtensionsOptions` so the extension loader canonicalizes both the resolved
`baseDir + path` and `baseDir` after the string-level `assertRelativeExtensionPath` guard, closing a
symlink-traversal vector where a relative path passing the string check could resolve through a symlink to
an arbitrary absolute location. The option defaults to `undefined` (off) for stubs without a real filesystem;
composition sites in `ts-rule-engine` and `ts-dual-workflow-engine` forward it from their callers.

**Addendum (2026-07-10, task 0041 verify):** real import policy gets real confinement by default —
`ts-rule-engine`'s `loadExtensionsIntoHost` defaults `realPath` to the node canonicalizer whenever the
default (real dynamic-import) `moduleLoader` is in effect; pass `realPath: undefined` explicitly to opt out
(pnpm/Nix symlinked layouts). A custom `moduleLoader` owns its confinement policy — no default applies.
`ts-dual-workflow-engine` requires an explicit `moduleLoader`, so confinement there stays caller-owned.

---

## ADR-023: Advisory Verdicts — Runtime Root Portability (A1), ProcessExecutor Interface (A2), Open Importer Source Registry (A3), InboxMessageDao Port (A4)

**Status:** Accepted (follow-up) · **Date:** 2026-07-10 · **Targets:** `@gobing-ai/ts-runtime`, `@gobing-ai/ts-ai-runner`, `@gobing-ai/ts-llm-jsonl-importer`, `@gobing-ai/ts-db`

All four advisory candidates from the 2026-07-10 codex review are **accepted as follow-up tasks** (no
implementation in task 0041): (A1) injectable `RuntimePaths` seam for cwd/home portability; (A2) publish
`ProcessExecutor` interface as the canonical type with concrete classes as default wiring behind a factory;
(A3) `runJsonlImport(source | SourceDefinition, …)` overload to open the importer source registry; (A4)
ai-runner-owned `MessageStore` interface that `InboxMessageDao` satisfies structurally, loosening ts-db
coupling consistent with the ts-db-as-optional-peer direction (task 0040).

**Addendum (2026-08-12, task 0061).** The A2 leftover — `getGitContext` in `@gobing-ai/ts-ai-runner`
still default-constructing the deprecated `BunSyncProcessExecutor` — is **closed**. `getGitContext` is
now async (`Promise<string | null>`) and defaults to `nodeBunFactory.createProcessExecutor()`. A
deprecated `getGitContextSync` keeps the old sync semantics for one release. `BunSyncProcessExecutor`
remains a published (deprecated) `@gobing-ai/ts-runtime` export for other out-of-repo sync callers; only
this package stopped default-constructing it. R16 (importer ETL table/DDL locality) also landed in the
same task: `HISTORY_IMPORT_SCHEMA_SQL` no longer hard-codes any `history_etl_*` CREATE; every built-in
ETL table is created solely by `ETL_TABLE_DDL` / `ensureTargetTables` looping `SOURCE_DEFINITIONS`, so
adding a built-in source no longer requires editing the static SQL.

**Amendment (2026-09-16, task 0068 C02).** The R16 eager-materialization guarantee above is
**superseded**: `applyHistoryImportSchema` installs the static contract and bookkeeping tables only,
and each generic `history_etl_*` table is materialized lazily by `ETL_TABLE_DDL` on the first accepted
write. Reason: schema application and empty scans must not leave unused empty tables behind.
**Detail:** `packages/llm-jsonl-importer/README.md` (Stored Tables),
`packages/llm-jsonl-importer/src/jsonl-importer-dao.ts`.

---

## ADR-024: SchedulerAdapter.stop() Drains In-Flight Ticks

**Status:** Accepted · **Date:** 2026-07-31 · **Targets:** `@gobing-ai/ts-infra` · **Amends:** ADR-014

**Decision:** `SchedulerAdapter.stop()` drains in-flight ticks, bounded by a configurable
`drainTimeoutMs`, rather than abandoning them.

**Context.** `NodeSchedulerAdapter` launched each tick as a floating promise with no retained handle, so
`stop()` could clear future timers but had no way to observe — let alone await — a tick already executing.
`Application` documents shutdown (`application/index.ts`) as a deterministic reverse fan-out, so
`await app.stop()` followed by process exit could tear down an action mid-execution: a torn DB write or a
half-flushed batch. The defect is identical in shape to the `DBQueueConsumer` drain race fixed alongside
this decision, differing only in blast radius (the consumer additionally asserted a clean drain it did not
perform; the scheduler made no claim at all).

**Alternatives considered.** Abandoning in-flight ticks was rejected because it contradicts the documented
deterministic shutdown and leaves no path to observe completion. Mirroring the proven
`drainTimeoutMs` + `settleWithin` shape from `DBQueueConsumer` (rather than inventing a second mechanism)
keeps the two adapters from drifting; `settleWithin` is therefore extracted to
`packages/infra/src/internals/drain.ts` and shared by both.

**Node adapter.** Retains tick promises in a `Set<Promise<void>>` (unlike the consumer's single
`pollPromise` + `inFlight` counter — `setInterval` can stack ticks when action duration exceeds the
interval). `_onScheduledTick` never rejects (try/catch records `scheduler.job.failed.total`), so
`p.then(cleanup, cleanup)` removes the entry on both paths with no unhandled-rejection risk. `stop()` shares
a single absolute deadline across all awaited ticks so the bound is not compounded per tick.

**Cloudflare adapter.** `stop()` is a deliberate no-op: Workers fire Cron Triggers externally (no timer to
cancel here) and `handleScheduledEvent` already bounds each action via `ctx.waitUntil()`, the runtime's own
drain. The contract — "future ticks cancelled, in-flight work bounded" — holds without an explicit wait.

**Compatibility.** Classified as a **fix**, not a breaking change: the `stop()` signature is unchanged
(`Promise<void>`) and callers that already `await stop()` continue to work. The only observable difference
is timing — `stop()` may block up to `drainTimeoutMs` (default 30000) when a tick is in flight — which is
the behaviour `Application`'s deterministic shutdown already assumed it had. Prior behaviour was a bug.

## ADR-025: Run Interruption Contract — Ownership Claim, Rerun-Enter Resume, Interrupted Status

**Status:** Accepted · **Date:** 2026-09-19 · **Targets:** `@gobing-ai/ts-dual-workflow-engine` · **Breaking:** 0.5.0

**Decision:** Durable runs gain a first-class interruption lifecycle. `WorkflowStatus` widens with
`'interrupted'`; `WorkflowPersistenceAdapter` gains two required methods — `claimRunOwnership(runId, owner,
expectedStatuses)` (CAS paused/interrupted → running, recording `owner_attempt`/`owner_pid` at the mutation)
and `interruptRun(runId, reason)` (CAS running → interrupted). `resumeRun` accepts interrupted runs via two
modes: `skip-enter` (default for paused; pause-point actions are treated as complete) and `rerun-enter`
(default for interrupted; re-executes on-enter actions, permitted only into states/nodes explicitly marked
`resumeRerun: true`, refused loudly with `FSMError` otherwise). A lost claim race raises typed
`WorkflowResumeError` carrying the winning owner.

**Context.** Resume previously executed an unconditional `finalizeRun(runId, 'running', '')` — status flip
without ownership. Two operators resuming the same durable run after a crash both proceeded: actions ran
twice, the second writer's phase snapshots clobbered the first's, and nothing recorded which process owned
the run. Separately, resume only accepted paused runs, so a crashed process left the run stuck in `running`
forever (no crash marker, no recovery path), and the resume-skip semantics silently swallowed enter actions
on state-machine runs that resumed from a persisted snapshot — correct for pauses, wrong for interruptions
whose actions may never have executed.

**Alternatives considered.** Lease/heartbeat ownership (expiring locks) was rejected: no runtime in this
monorepo has a shared clock guarantee, and the failure mode (silent lease steal) is worse than the loud one
(explicit interrupt + fresh claim). Resume-without-claim (status check only) was rejected as it preserves
the original TOCTOU. Silent rerun of unmarked states was rejected — re-executing non-idempotent actions
(onEnter that increments counters, emits messages) must be opt-in at the workflow author's level.

**Schema.** The `runs` table gains `owner_attempt TEXT`, `owner_pid INTEGER`, `interrupt_reason TEXT`.
Fresh databases get the columns in `CREATE TABLE`; existing databases via guarded `ALTER TABLE` statements
in `WORKFLOW_ENGINE_MIGRATIONS_SQL` (duplicate-column errors swallowed). `claimRunOwnership` clears
`completed_at` (the legacy resume wrote `''`; NULL is the real empty value).

**Compatibility.** Breaking by design (0.5.0): the status union widened, two required adapter methods were
added, `workflow.run.resumed` gained required payload fields (`resumeMode`, `ownerAttemptId`), and one event
was added (`workflow.run.interrupted`). Known implementors (`ObservableWorkflowAdapter`,
`WorkflowActionTraceWriter` in gobing.ai/spur-new) are updated in the same change window. Callers that never
touch resume/interrupt semantics are source-compatible apart from the adapter interface.

**Addendum (2026-09-23, task 0086 R8): owner-fenced finalization.** The claim race above still had an
unfenced tail: `finalizeRun` wrote status unconditionally, so a stale owner could still flip a run that a
fresh owner had claimed. `finalizeRun` therefore takes an optional fence
`{ readonly ownerAttempt: string }`: when present, the DB adapter finalizes with a conditional
`UPDATE … WHERE status = 'running' AND owner_attempt = ?` plus a read-back, and the memory adapter
predicates its write on the same fields — both return `false` when ownership was lost. `RunLifecycle`
passes the claim's `owner_attempt` through; a fenced finalize that loses emits `workflow.run.stale_owner`
(severity `warning`) and throws `WorkflowResumeError`. Callers that omit the fence keep the legacy
unconditional write. Deliberately out of scope (per task Q&A): step/state/transition writes remain
unfenced — a stale owner can still clobber a single action-phase row before its next finalize is refused;
the finalize fence bounds the damage to that window without widening the adapter contract to every write.
Callers wanting end-to-end coverage should re-claim before long action phases.

---

## ADR-026: Application-Owned HITL Decision Policy

**Status:** Accepted · **Date:** 2026-09-20 · **Targets:** `ts-ai-runner`, `ts-dual-workflow-engine`, downstream applications

`ts-ai-runner` owns the provider-neutral DecisionMaker contract, input/response validation, and
provider error translation. `ts-dual-workflow-engine` owns action execution, durable state, resume,
and the neutral `HitlResponder` contract. The workflow package does not import ai-runner or expose
AI-specific action extensions. A boundary rule enforces this separation.

Consuming applications own HITL action implementations, evidence gathering, automatic-mode policy,
and the switch between DecisionMaker and existing response behavior. In Spur, the existing
`hitl.*` actions remain authoritative; an optional responder integration composes A2 with the
existing responder fallback. Its activation flag and evidence policy belong to Spur configuration,
not to the shared engine. A2 supplies structured choices, not arbitrary free-text input.

**Alternatives:** An upstream action-override extension duplicates Spur's request construction,
events, cancellation semantics and answer-variable handling. A built-in engine AI dependency
couples unrelated workflow consumers to application policy. Both are rejected in favor of the
existing responder seam. A reusable responder adapter can be extracted if another application
needs the same behavior; it must not reimplement application actions.

**Recovery contract:** Action audit finalization is awaited before routing; a failed write is not
silently discarded. Paused snapshots retain only the last action's `ok` bit plus effective variables
and transition counts. Existing-key run attachment returns the persisted position without replay;
`owner_attempt` identifies the creator as well as subsequent resume owners. Custom persistence
adapters must preserve it at creation/attachment. Wrappers that deliberately swallow errors retain
their own weaker durability guarantee.

**Limits:** A responder cannot assess a HITL state skipped by an automatic workflow route. Changing
that route is an application-owned policy choice. Existing pauses remain intact; model probabilities
alone do not establish decision quality, and the host owns uncertainty/unavailability fallback.

---

## ADR-027: Local Laya Decision Backend Ships as `ts-laya-mlx` and Executes the Vendored MLX Runtime over a Process Bridge

**Superseded in part by ADR-043 (2026-12-02):** `ts-laya-mlx` is retired; `laya-local` lives in `ts-ai-decision`. ADR-044 also removes the MLX runtime choice.

**Status:** Accepted · Built: 2026-09-21 (feature J) · **Date:** 2026-09-20 · **Targets:** `ts-laya-mlx` (new), `ts-ai-runner`

**Decision.** A second `DecisionDriver` for the neutral decision surface ships as its own
lockstep-versioned workspace package, `@gobing-ai/ts-laya-mlx` (source `packages/laya-mlx`). It
executes genuine MLX by driving the checkpoint's own Python runtime as a long-lived JSON-lines
worker over `ProcessExecutor.runStreaming()`, not by reimplementing the forward pass. The host
requirement — macOS on Apple Silicon plus a Python interpreter carrying the `laya-mlx` package — is
declared and validated at construction, never hidden. Weights are resolved and cached by the
worker, never redistributed in the tarball.

**Why.** The checkpoint ships a batch `predict` entry point whose question map is one-to-one with
`DecisionDriver.ask`, so this package writes and maintains zero numeric code and inherits the
upstream 63-question parity instead of re-earning it. A subprocess bridge is also the mechanism
every other CLI-backed backend needs — Apple's `fm` among them — so one seam serves all of them
rather than one per engine.

**Consequences.** Python is a runtime prerequisite and the package is platform-locked; a portable
engine (an ONNX export executed by `onnxruntime-node`) is recorded as a follow-on feature, not a
competing design. This supersedes the ONNX-first reading of this ADR dated the same day, whose
stated premise — that MLX exposes no JavaScript array/`nn` binding — was false: `@mlx-node/core`
exposes one. A native port was reconsidered on that correction and still rejected: it is the
costliest path, its `nn` surface is undocumented for external composition, and its published
binary carries a macOS 26 deployment floor.

**Detail:** `docs/03_ARCHITECTURE.md` § laya-mlx; shapes in `docs/design/laya-local-decision-backend.md`.

---

## ADR-028: Backend Selection Is One-Way — `ts-ai-runner` Never Depends on a Driver Package

**Superseded in part by ADR-043 (2026-12-02):** the contract moved to `ts-ai-decision`, so the one-way rule now reads ai-runner ↔ ai-decision, and the retired driver packages no longer exist.

**Status:** Accepted · Built: 2026-09-21 (feature J) · **Date:** 2026-09-20 · **Targets:** `ts-ai-runner`, `ts-laya-mlx`

**Decision.** `ts-ai-runner` may name a backend (`"typesafe"` | `"laya-local"`) and resolve it when a
decision is first asked, but it declares no dependency on `@gobing-ai/ts-laya-mlx` and imports no
symbol from it at module scope. The dependency edge points only from driver package to
`ts-ai-runner`, which owns the neutral types. `createDecisionMaker({ driver })` stays the primitive;
the named selector is additive sugar over it.

**Why.** A driver package must import the neutral contract, so any reverse edge would close a cycle
across the workspace graph.

**Detail:** `docs/03_ARCHITECTURE.md` § laya-mlx; boundary rule under `.spur/rules/typescript/`.

**Amendment (2026-10-18, ADR-039).** The `typesafe` selector joins the dynamically resolved backends:
its driver moves to `ts-ai-decision`, and `ts-ai-runner` keeps no concrete driver. Why: the contract
package carries no vendor SDK. Detail: ADR-039.

---

## ADR-029: Apple `fm` Decision Backend Ships as `ts-decision-fm` over a One-Shot Process Bridge

**Superseded in part by ADR-043 (2026-12-02):** `ts-decision-fm` is retired; the fm provider lives at `ts-ai-decision/src/providers/fm`, still over the one-shot process bridge.

**Status:** Accepted · **Date:** 2026-09-23 · **Built:** 2026-09-23 · **Targets:** `ts-decision-fm` (new), `ts-ai-runner`

**Decision.** A third `DecisionDriver` ships as its own lockstep-versioned workspace package,
`@gobing-ai/ts-decision-fm` (source `packages/decision-fm`), selected in `ts-ai-runner` as backend
`"fm-local"` under ADR-028's one-way rule. It answers a whole question map per sample with one
`fm respond --schema` call over `ProcessExecutor`; it does not run `fm serve`. New driver packages
are named `ts-decision-<engine>`; `ts-laya-mlx` keeps its published name.

**Why.** `fm` is a macOS 27 system binary with guided generation built in, so a one-shot subprocess
needs no Python, weights, or server lifecycle — and `fm serve` was verified to add no capability
(no logprobs, no `n>1`).

**Detail:** `docs/03_ARCHITECTURE.md` § decision-fm; shapes in `docs/design/decision-fm-backend.md`.

---

## ADR-030: `fm` Answer Probabilities Are Empirical Sample Frequencies

**Status:** Accepted · **Date:** 2026-09-23 · **Built:** 2026-09-23 · **Targets:** `ts-decision-fm`

**Decision.** The `fm-local` driver derives every probability from k independent non-greedy samples
(label frequency), and `confidence` from that empirical distribution with the same normalized-entropy
formula the Laya reference uses. A deterministic mode draws one greedy sample. The estimator and k
are declared on the driver. The model is never asked to state its own confidence.

**Why.** `fm` exposes no token log-probabilities on either the CLI or `fm serve` (verified
2026-09-23), and self-reported confidence would fabricate calibration the neutral contract forbids.

**Detail:** `docs/design/decision-fm-backend.md` § Probability estimation.

---

## ADR-031: `fm` Joins `ts-ai-runner` as a Text-Only Agent, Excluded from Auto-Selection

**Status:** Accepted · **Date:** 2026-09-23 · **Built:** 2026-09-23 · **Targets:** `ts-ai-runner`

**Decision.** `fm` becomes an `AgentName` with a shim covering detection, availability, prompt
execution, structured output, and transcript sessions, and it is marked text-only: it has no file or
shell tools. It is absent from `TIER1_PRIORITY`, so automatic selection never resolves to it; an
explicit `fm` request still does.

**Why.** Downstream callers get Apple's on-device model through the same runner, and auto-selection
cannot route tool-using work to a model that would only narrate the edits.

**Detail:** `docs/design/decision-fm-backend.md` § `fm` agent in `ts-ai-runner`.

---

## ADR-032: Browser Profile Sessions Ship as `ts-browser-automation` with a Sanctioned Playwright Adapter and Peer-Only Playwright Dependency

**Status:** Accepted · **Date:** 2026-09-26 · **Targets:** `ts-browser-automation` (new)

**Decision.** Reusable Playwright persistent profile sessions ship as their own
lockstep-versioned workspace package, `@gobing-ai/ts-browser-automation` (source
`packages/browser-automation`, task 0088). One internal launcher module
(`src/launcher.ts`) is the single sanctioned exception to the ADR-011 addendum / ADR-014
platform-API ownership rule, and only for the browser lifecycle: it may import
`node:fs/promises` (owner-only `0o700` creation of the profile directory; existing
directories are adopted in place) and it runtime-lazily `import('playwright')` so a missing
peer fails with a clear, actionable error instead of an import-time crash. Every other
generic operation — path resolution and existence checks — routes through
`@gobing-ai/ts-runtime`. `playwright` is a required peer dependency at `^1.55.0` (matching
knowledge-kit's current 1.55.0) plus a pinned `1.55.0` devDependency for typecheck and
tests; consumers own the browser install (`playwright install chromium`).

**Why.** Playwright only exists where a Chromium lifecycle exists, so a peer dependency
keeps the package installable and type-safe without forcing a browser download on
consumers that never open one. A single adapter module keeps the exception auditable and
mirrorable into `.spur/rules/typescript/runtime-boundaries.yaml` (same pattern as
`packages/infra/src/application-node.ts` for ADR-014 subpath adapters). The persistent
user-data directory holds cookies and local storage, so creation is owner-only and the
adapter never logs or exports profile contents.

**Consequences.** The package is Node/Bun-only and requires the consumer to install
Playwright plus Chromium. `.spur/rules/typescript/runtime-boundaries.yaml` lists
`packages/browser-automation/src/launcher.ts` among the `no-direct-fs-io` adapter
exclusions, added in the same change; no `no-direct-node-path` exclusion is required
because path math routes through `ts-runtime`. `connectOverCDP` and `storageState` export
stay deferred — callers get the typed `BrowserContext`/`Page` and own any site-specific CDP
commands via `context.newCDPSession(page)`.

**Detail:** `docs/03_ARCHITECTURE.md` § browser-automation;
`docs/design/browser-profile-sessions.md`; README under `packages/browser-automation/`.

## ADR-033: Declarative AI Decision Catalogs Ship as `ts-ai-decision`, a Fallback-Guaranteed Hub over `DecisionMaker`

**Status:** Accepted · built 2026-10-03 (feature N) · **Date:** 2026-10-02 · **Targets:** `ts-ai-decision` (new)

**Decision.** Static, named AI decision points are declared in YAML catalog files and served by an
in-process `DecisionHub` in a new lockstep-versioned package, `@gobing-ai/ts-ai-decision` (source
`packages/ai-decision`, feature N). A catalog decision is a TypeSafe Jev question (`type` choice |
score | noul, templated `instructions`, `criteria`) plus typed `parameters`, a reserved caller
`instructions` parameter, and a mandatory `fallback`. Templates use `${params.<name>}` only.
`decide(id, input)` asks exactly one question and never rejects because of the model: an
unavailable backend, timeout, backend error or answer below the confidence floor resolves to the
declared fallback with `source: 'default'`. Only caller errors and catalog load errors throw. The
package bundles all three backends as direct dependencies: `typesafe` through `ts-ai-runner`, and
`fm-local` / `laya-local` through `ts-decision-fm` / `ts-laya-mlx`, injected as
`createDecisionMaker({ driver })`.

**Why.** Consumers keep hand-rolling prompt assembly, input validation and confidence-gated fallback
(Spur's `decide` action); one declarative, schema-checked contract replaces that glue, and a
separate package keeps it out of the neutral `ts-ai-runner` contract (ADR-026) with ADR-028's
one-way dependency.

**Consequences.** One more published package (README, release, docs). The fallback policy that
ADR-026 assigns to applications gets a reusable library default, and applications opt in by
declaring a catalog. Depending on the driver packages keeps the ADR-028 direction (ai-decision →
driver → ai-runner) and makes local backends resolvable without relying on the consumer's install
layout. Catalog loading reuses `ts-runtime`'s `parseStructuredConfig`, so the package needs no YAML
dependency and no platform-API exception. Network serving, caching, multi-decision batching,
persistence, JSON catalogs and template logic stay out of scope.

**Amendment (2026-10-03, feature N R15–R17).** Makers are selected by name from a
`DecisionMakerRegistry`. It pre-registers the three bundled backends (`typesafe`, `fm-local`,
`laya-local`), and consumers register more. The catalog key `backend` becomes `maker`, which names
any registered maker. Precedence is per-call `maker` → decision → catalog default → hub
`defaultMaker`, and an unregistered name fails loudly instead of falling back. Why: one string
should route any decision to any maker, built-in or the consumer's own.

**Detail:** `docs/03_ARCHITECTURE.md` § ai-decision; `docs/design/ai-decision-catalog.md`;
feature N.

**Amendment (2026-10-18, ADR-038/ADR-039).** The registry pre-registers a fourth lazy built-in,
`llm-agent`, and `ts-ai-decision` now holds driver code: the TypeSafe driver and the agent-backed
driver. Why: the hub is already the one package that bundles every backend. Detail: ADR-038, ADR-039.

**Amendment (2026-10-19, ADR-040).** `maker` may name an ordered fallback chain, a decision or call may
name a `shadow` maker, and fallback results carry the caught `error`. `decide` still never rejects for
backend outcomes. Detail: ADR-040.

**Amendment (2026-10-21, ADR-041).** `ts-laya-mlx` is no longer a hard dependency of `ts-ai-decision`.
It stays bundled on macOS as an optional dependency and is omitted on other operating systems. Detail: ADR-041.

---

## ADR-034: Static Dependency DAG Workflow Mode

**Status:** Accepted · **Date:** 2026-10-04 · **Targets:** `@gobing-ai/ts-dual-workflow-engine`

**Decision.** A third declarative workflow mode (`kind: 'dag'`) is introduced alongside `state-machine`
and `transition-flow`. Nodes declare prerequisite dependencies via `dependsOn: string[]` and optional
`dependencyPolicy: 'all' | 'any'`. The graph is strictly validated to be acyclic at load time using
topological cycle detection. Legal cycles remain exclusively supported in FSM and transition-flow modes.

**Why.** Dataflow pipelines, build graphs, and multi-stage dependency workflows require prerequisite-driven
readiness rather than single-cursor state hops, while cycle freedom ensures dependency schedulers cannot deadlock.

**Detail:** `docs/03_ARCHITECTURE.md` § dual-workflow-engine; `schemas/dag-workflow.schema.json`.

---

## ADR-035: Fresh-Run Start State (`startState` + per-state `startable`)

**Status:** Accepted · **Date:** 2026-10-05 · **Targets:** `@gobing-ai/ts-dual-workflow-engine`

**Decision.** `WorkflowRunOptions` gains `startState?: string`; `StateDef` and `FlowNodeDef` gain
`startable?: boolean`. With `startState` set, the driver begins at that state/node with **fresh-run**
semantics — no snapshot is loaded, `resumeMode` stays undefined, `transitionsTaken` starts at 0, and the
start state's on-enter/node action executes. `WorkflowService.run` validates before the run row is created
and refuses with `FSMError` when the target is undeclared, terminal, a failure state, not marked
`startable: true`, or when the workflow is `kind: 'dag'`. Absent `startState`, the code path is unchanged.

**Why.** A run that finished without doing all the work the consumer wanted had no engine entry point to
continue it: `resume()` targets the same run, loads its snapshot and defaults to `skip-enter`, and
`resumeRun` accepts only `paused`/`interrupted`. A consumer re-driving a tail — re-publishing after fixing a
credential — therefore had to re-execute every earlier node or leave the engine. The marker is per-state
because a mid-graph start on a state that assumed earlier artifacts must fail loud; there is deliberately no
workflow-level allow and no caller override flag.

**Alternatives considered.** Composing existing `reseedRun` + `resumeRun({ resumeMode: 'rerun-enter' })` was
rejected as the primary path: it needs an existing run row (so validation happens *after* the row exists,
losing the no-side-effects-on-refusal property), splits refusals across three call sites and two error types,
emits `workflow.run.reseeded` at `severity: 'warning'` on every use, and reuses `resumeRerun` — declared for
interruption safety — for a different meaning. Overloading the drivers' private `resumeFromState` /
`resumeFromNode` parameter was rejected: that branch loads a snapshot and defaults `resumeMode` to
`skip-enter`, which would silently skip the start state's action — the exact failure this feature prevents.
DAG start states are out of scope; DAG already resumes at node level.

**Detail:** `docs/03_ARCHITECTURE.md` § dual-workflow-engine; `packages/dual-workflow-engine/README.md`
§ Fresh-run Start State; feature C (task 0102).

---

## ADR-036: Per-State Display Metadata (`StateDef.display`)

**Status:** Accepted · **Date:** 2026-10-07 · **Targets:** `@gobing-ai/ts-dual-workflow-engine`

**Decision.** `StateDef` gains `display?: StateDisplay` — `{ phase: string; phaseTitle?: string; title?:
string; show?: 'plan' | 'on-entry' }`. The nested object joins the state object's `.strict()` zod schema
as `StateDisplaySchema` and the packaged state-machine JSON schema with the same shape
(`additionalProperties: false`), so unknown display sub-keys, empty labels and invalid `show` values fail
definition load with the offending `display` path. The field is presentation-only: drivers, services and
persistence never read it, a definition without `display` parses to the identical object as before, and
runs with and without annotations visit the same states and emit the same events.

**Why.** Consuming plan generators need per-state phase metadata authored in the workflow YAML itself;
the engine's strict state schema rejected any unknown state key, forcing consumers to either strip keys
at load (hiding author intent) or fork the schema. One nested `display` object keeps presentation keys
out of the state's execution namespace and gives presentation fields a single strict place to grow.

**Alternatives considered.** Flat `phase` / `title` keys on `StateDef` were rejected: they widen the
state's execution namespace and leave the presentation surface unbounded as fields accumulate. Extending
`FlowNodeDef` / DAG nodes was deferred (YAGNI): only state-machine dev pipelines currently need plan
phases; add `display` to `FlowNodeDef` when a transition-flow workflow first needs a plan. The packaged
JSON schema's pre-existing drift on `resumeRerun` / `startable` remains recorded and out of scope.

**Detail:** `docs/03_ARCHITECTURE.md` § dual-workflow-engine; `packages/dual-workflow-engine/README.md`
§ State Display Metadata; task 1103 (feature I13).

---

## ADR-037: Hosted Clef Decision Backend Ships as ts-decision-clef through APIClient

**Superseded in part by ADR-043 (2026-12-02):** `ts-decision-clef` is retired; the Clef provider lives in `ts-ai-decision/src/providers/clef.ts`, still through `APIClient`.

**Status:** Accepted · built 2026-10-09 (feature A3) · **Date:** 2026-10-09 · **Targets:** `ts-decision-clef` (new), `ts-ai-runner`

**Decision.** Publish `@gobing-ai/ts-decision-clef` from `packages/decision-clef` as an
additive `DecisionDriver` implementing hosted Workers AI REST for `clef` and
`clef-flash`. The adapter uses the existing portable `ts-infra` `APIClient`;
account and token are explicit caller configuration. Its default is `clef-flash`,
with configured and per-request model selection. No Cloudflare SDK is introduced.

**Reason.** The existing driver and HTTP seams already hide typed mapping, response
validation and transport policy; a separate package lets consumers choose Clef
without changing existing backend defaults or provisioning a local GPU runtime.

**Boundary.** Dependencies point from Clef to ai-runner/infra, never in reverse.
Consumers inject the driver with `createDecisionMaker({ driver })` or manually
register a maker using the existing registry. There is no new ai-runner backend
selector or bundled registry maker. The existing question and answer validators
become named ai-runner exports for reuse by external drivers.

**Alternatives.** Binding plus REST adds an unrequested second transport; local
joint-head inference adds a GPU/Python bridge. Both remain outside this slice.
Reusing the TypeSafe SDK outside its owning adapter would violate the established
SDK boundary. No direct-fetch exception is needed.

**Detail:** `docs/03_ARCHITECTURE.md` § decision-clef;
`docs/design/decision-clef-backend.md`; feature A3.

---

## ADR-038: A Sampled-Driver Core Lives in `ts-ai-runner`; the Agent-Backed LLM Decision Driver Lives in `ts-ai-decision`

**Status:** Accepted · **Date:** 2026-10-18 · **Built:** 2026-10-19 (tasks 0114-0116) · **Targets:** `ts-ai-runner`, `ts-decision-fm`, `ts-ai-decision` (feature O1)

**Decision.** The engine-agnostic half of the `fm-local` driver — prompt rendering, declared options,
JSON answer parsing, k-sample frequency estimation and entropy confidence (ADR-030) — moves into a
pure, dependency-free `createSampledDriver` core under `ts-ai-runner/src/decision`. `ts-decision-fm`
becomes an fm sampler over that core with unchanged answers and exports. A new agent-backed driver,
`createAgentDriver`, samples any `ts-ai-runner` agent/model through `AiRunner.runPromptCommand` in an
isolated scratch directory, ships in `ts-ai-decision`, and is pre-registered as the lazy built-in
maker `llm-agent`.

**Why.** `ts-ai-decision` already depends on `ts-decision-fm`, so a shared core can only sit below
both, beside the validators ADR-037 already exports to external drivers.

**Detail:** `docs/03_ARCHITECTURE.md` § Decision backends (built — ADR-038/ADR-039);
`docs/design/llm-agent-decision-backend.md`; feature O1.

---

## ADR-039: `ts-ai-runner` Owns Only the Neutral Decision Contract; the TypeSafe Driver Moves to `ts-ai-decision`

**Superseded in part by ADR-043 (2026-12-02):** `ts-ai-runner` no longer owns the contract either; `ts-ai-decision` owns the contract and every provider.

**Status:** Accepted · **Date:** 2026-10-18 · **Built:** 2026-10-19 (task 0116) · **Targets:** `ts-ai-runner`, `ts-ai-decision` (feature O1)

**Decision.** `createTypesafeDriver` and the pinned `@typesafe-ai/sdk` dependency move from
`ts-ai-runner` to `ts-ai-decision`. `ts-ai-runner` keeps the neutral types, errors, validators,
sampled-driver core and `createDecisionMaker`; its `typesafe` backend selector survives one release as
a deprecated dynamic import of `@gobing-ai/ts-ai-decision` under ADR-028's one-way rule, then is
removed. The `packages/laya-mlx` directory is not renamed.

**Why.** A coding-agent runner should not carry a pre-1.0 vendor decision SDK for consumers that never
decide, and every other concrete backend already lives outside it.

**Consequences.** Direct `createDecisionMaker()` callers relying on the `typesafe` default (Spur) must
install `ts-ai-decision` or inject a driver before the bridge is removed. A directory-only rename of
`laya-mlx` was rejected: it would break the `dir == name − "ts-"` mapping every other package keeps,
and a real publish rename (ADR-029 kept `ts-laya-mlx`) costs a new npm bootstrap for no functional gain.

**Detail:** `docs/03_ARCHITECTURE.md` § Decision backends (built — ADR-038/ADR-039);
`docs/design/llm-agent-decision-backend.md` § TypeSafe relocation; feature O1.

---

## ADR-040: The Hub Owns Maker Fallback Chains, Shadow Makers and Fallback Diagnostics

**Status:** Accepted · **Date:** 2026-10-19 · **Built:** 2026-10-19 (tasks 0117-0119) · **Targets:** `ts-ai-decision` (feature O2) · **Amends:** ADR-033

**Decision.** `DecisionHub` gains three routing capabilities while keeping ADR-033's contract that
`decide` never rejects for backend outcomes and the declared `fallback` is the last resort:

1. **Fallback diagnostics.** A fallback result with reason `no-backend`, `timeout` or `error` carries
   `error: { name, message }` from the caught error (message capped at 500 characters).
   `low-confidence` and `accepted` results never carry `error`.
2. **Maker fallback chain.** `maker` (decision, `defaults`, per-call `DecideOptions.maker`) accepts a
   name or a non-empty ordered list of names. The hub tries each maker in order and advances only on
   `no-backend`, `timeout` or `error`; the first maker that returns a valid answer ends the chain,
   whether that answer is accepted or `low-confidence`. When more than one maker was tried the result
   carries `attempts[]` (`{ maker, reason, durationMs, error? }`, in order) and `maker` names the maker
   whose outcome is returned. Every listed name is checked at `load` (catalog) or before any backend
   call (per call), exactly as single names are today.
3. **Shadow maker.** A decision or a call may name one `shadow` maker. The hub asks it concurrently with
   the primary chain on the same rendered request; its outcome is reported as `result.shadow`
   (`{ maker, value?, confidence, reason, durationMs, error? }`) and never changes `value`, `source`,
   `reason` or `maker`. A shadow failure is recorded, never thrown.

**Why.** Downstream consumers (Spur, knowledge-kit) already route by name but cannot express
"local first, hosted when the local backend is down", cannot evaluate a candidate maker on live
traffic without switching to it, and log fallbacks with no cause — the hub discards the caught error.
All three are cross-maker concerns, which ADR-033 places in the hub rather than in each consumer.

**Consequences.** `DecisionDescriptor.maker` stays the first effective name and a new
`makers: readonly string[]` lists the full chain, so existing descriptor readers do not break. A
shadow doubles backend cost for the decisions that name one and adds latency up to the slower of the
two. Rejected for now: advancing the chain on `low-confidence` (a cascade — needs calibrated
confidence first, which sampled makers do not provide), sampling-rate or adaptive routing, and
shadow callbacks or background work that would outlive `decide`.

**Detail:** `docs/design/ai-decision-catalog.md` § Maker chains, shadow and diagnostics (ADR-040); feature O2.

---

## ADR-041: `ts-laya-mlx` Is a macOS-Only Optional Dependency of `ts-ai-decision`

**Superseded in part by ADR-044 (2026-12-02):** the optional dependency and the bundled bridge are gone; `laya-local` takes a caller-loaded laya-ts agent.

**Status:** Accepted · **Date:** 2026-10-21 · **Amends:** ADR-033

**Decision.** `@gobing-ai/ts-laya-mlx` declares `"os": ["darwin"]`. `@gobing-ai/ts-ai-decision` lists it
under `optionalDependencies` and loads it with a dynamic `import()` only when `laya-local` is first
resolved. A failed import becomes `DecisionConfigError` (`LAYA_BACKEND`); the hub maps that to
`reason: 'no-backend'` and the declared fallback. macOS installs still receive the package and its
native stack.

**Why.** As a regular dependency the package installs `@johnhenry/backend-mlx`, whose optional
dependency `koffi` runs an install script on every platform. Non-macOS hosts cannot run MLX, and
Bun blocks that script. An optional dependency without an `os` gate still installs. An optional peer
would not install on macOS either.

**Detail:** `docs/03_ARCHITECTURE.md` § ai-decision; `docs/design/ai-decision-catalog.md`.

---

## ADR-042: Hosted Gemini Decision 1 and GPT-6 Luna Decision Backends Ship as `ts-decision-gemini` and `ts-decision-openai` through `APIClient`

**Superseded in part by ADR-043 (2026-12-02):** both packages are retired; the providers live in `ts-ai-decision/src/providers/{gemini,openai}.ts`, still through `APIClient`.

**Status:** Accepted · **Date:** 2026-11-17 · **Built:** 2026-11-17 (feature O3, tasks 0120-0121) · **Targets:** `ts-decision-gemini` (new), `ts-decision-openai` (new) (feature O3)

**Decision.** Publish `@gobing-ai/ts-decision-gemini` (`packages/decision-gemini`) and `@gobing-ai/ts-decision-openai` (`packages/decision-openai`) as additive `DecisionDriver` packages implementing Google's Gemini Decisions API (`gemini-decision-1` via `POST /v1beta/decisions`) and OpenAI's Decisions API (`gpt-6-luna` via `POST /v1/decisions`). Both adapters use `@gobing-ai/ts-infra` `APIClient` with explicit caller credentials (`apiKey`, optional `baseURL`, `model`, `timeoutMs`, `fetch`) and `@gobing-ai/ts-ai-runner` validators and `DecisionError` taxonomy. No external vendor SDK (`@google/genai` or `openai`) is introduced.

**Reason.** Follows ADR-037 (`ts-decision-clef`): keeping each hosted REST adapter in its own thin package over `APIClient` avoids pulling vendor SDKs into `ts-ai-runner` or `ts-ai-decision`, lets consumers install only the provider(s) they use, and enables deterministic `fetch`-injected testing.

**Boundary.** Dependencies point from `ts-decision-gemini` and `ts-decision-openai` to `ts-ai-runner` and `ts-infra`, never in reverse. Consumers inject either driver via `createDecisionMaker({ driver })` or register a lazy maker in `DecisionMakerRegistry`. Existing `ts-ai-runner` backend selectors and `ts-ai-decision` built-in maker lists remain unchanged.

**Detail:** `docs/design/gemini-and-openai-decision-backends.md`; feature O3.

---

## ADR-043: `ts-ai-decision` Owns the Decision Contract and Every Embedded `DecisionProvider`

**Status:** Accepted (built) · **Date:** 2026-12-02 · **Targets:** `ts-ai-decision`, `ts-ai-runner`, retired `ts-decision-fm`, `ts-laya-mlx`, `ts-decision-clef`, `ts-decision-gemini`, `ts-decision-openai` (feature O4) · **Supersedes (on build):** the package-placement parts of ADR-027, ADR-029, ADR-037, ADR-041, ADR-042; the contract-ownership parts of ADR-028, ADR-038, ADR-039

**Decision.** Move the neutral decision contract (`DecisionMaker`, `createDecisionMaker`, types, errors,
validators, sampled-driver core) from `ts-ai-runner` into `ts-ai-decision`, and rename the backend seam
`DecisionDriver` → `DecisionProvider`, keeping a one-release deprecated alias. Fold every concrete
provider (typesafe, kev-local, llm-agent, fm-local, laya-local, clef, gemini, openai) into
`ts-ai-decision`'s main barrel as lazily constructed registry built-ins. Retire the five per-backend
packages from the workspace. `ts-ai-runner` keeps no decision code and drops its backend selectors.
Ships as breaking lockstep `0.9.0`.

**Why.** Downstream consumers need one install and one import path. The per-package split existed to
isolate vendor SDKs, but the hosted providers use `APIClient` and carry none.

**Detail:** `docs/design/ai-decision-consolidation.md`; feature O4.

---

## ADR-044: `laya-local` Adapts a Caller-Loaded laya-ts Predictor; the MLX Process Bridge Is Removed

**Status:** Accepted (built) · **Date:** 2026-12-02 · **Targets:** `ts-ai-decision` (feature O4) · **Supersedes (on build):** ADR-027 runtime choice, ADR-041

**Decision.** `laya-local` maps answers from a caller-supplied object exposing laya-ts's
`predict(state, questions)` (a structural port), with no dependency on `laya-ts`, `@johnhenry/laya` or
any MLX package. The caller loads the ONNX checkpoint with laya-ts.

**Why.** laya-ts (laya v0.5.12) runs in-process on any OS through ONNX, but it is not published to npm
and its Hugging Face repo ships no ONNX bundle, so a structural port is the only dependency-free
integration.

**Amendment (2026-12-03) — `laya-local` also loads its own agent.** The structural port stays for
callers that already hold a `laya-ts` agent, and it rises to the default: `createLayaProvider` also
accepts `{ modelDir, device?, loadAgent? }` and loads the agent itself on the first ask (memoised,
retried after a failed load, disposed with the provider). The `laya-local` built-in resolves an
explicit `agent`, then `providerOptions['laya-local'].modelDir`, then `LAYA_MODEL_DIR`, and throws
`DecisionConfigError` naming `LAYA_MODEL_DIR` when none is set.

The laya-ts source is **vendored** at tag `v0.5.12` (commit `a105ae3e`) under
`packages/ai-decision/src/vendor/laya-ts/` with its Apache-2.0 `LICENSE` and a `PROVENANCE.md`, built
by its own `tsconfig.vendor.json` into `dist/vendor/laya-ts/` and imported through a variable
specifier so the package `tsc` never follows it. `onnxruntime-node` stays an optional peer, never a
dependency. The vendored tree is exempt from Biome, the `runtime-boundaries` rules and the per-file
coverage gate through **path-scoped** exclusions only (`packages/ai-decision/src/vendor/**`); every
other package and every other file keeps every gate unchanged. Reasons: upstream code fails
`noExplicitAny`, imports `node:*` directly and predates the repo's stricter tsconfig, and "fixing"
vendor code would make refreshes unreviewable. Task 0131.

**Detail:** `docs/design/ai-decision-consolidation.md` § Provider factories; feature O4; vendored-
tree provenance in `packages/ai-decision/src/vendor/laya-ts/PROVENANCE.md` (task 0131).

---

## ADR-045: `kev-local` Is the TypeSafe Provider Against a Caller-Run Kev Server

**Status:** Accepted (built) · **Date:** 2026-12-02 · **Targets:** `ts-ai-decision` (feature O4)

**Decision.** The Kev local fallback provider reuses the TypeSafe provider with
`baseURL = http://127.0.0.1:8008`, `model = kev-latest` and a placeholder key. The library connects to a
Kev server but does not spawn or manage it. An unreachable server surfaces as `DecisionConnectionError`,
which `DecisionHub` classifies as `no-backend` (task 0126 R2) — "unreachable" is "no backend", and the
chain still advances past it.

**Why.** Kev 1.0 implements TypeSafe's System One API unchanged, so a separate wire client would duplicate the existing provider.

**Detail:** `docs/design/ai-decision-consolidation.md`; server lifecycle is follow-up feature O5.

**Amended by ADR-046 (2026-12-02):** the library may own the Kev process when the caller opts in (`startKevServer` / `autoStart`). Without that opt-in, the server is still caller-run.

## ADR-046: Opt-In Library-Owned Kev Server Lifecycle for `kev-local`

**Status:** Accepted · **Date:** 2026-12-02 · **Targets:** `ts-ai-decision` (feature O5) · **Amends:** ADR-045

**Decision.** `ts-ai-decision` exports `startKevServer(options)`.
- It spawns `uv run --extra serve python -m kev.serve` in a caller-supplied Kev checkout, only through
  `ts-runtime` `ProcessExecutor.runStreaming` (ADR-011/014).
- It is ready when `GET /v1/models` returns 200.
- It returns a handle whose idempotent `dispose()` sends SIGTERM, then SIGKILL after a grace period.

The `kev-local` built-in starts the server lazily only when
`providerOptions['kev-local'].autoStart` is set, and disposing the maker stops it. Without the opt-in, behaviour stays as in ADR-045.

**Why.** Every consumer that wants a zero-touch local fallback would otherwise re-implement spawn, wait and kill, and the
easy versions leak processes or block on full pipes. The readiness signal is cheap and exact: upstream binds uvicorn only after the checkpoint loads (kev/serve.py:351-356 @0a7b8d15).

**Constraints.**
- The library never clones the repo, installs `uv`, or provisions weights.
- The spawn passes `--fallback <run>`, so upstream never silently serves `runs/smoke` instead of the requested run.
- Dispose relies on `uv` forwarding SIGTERM, verified on uv 0.11.28. The SIGKILL escalation reaches only `uv` and may orphan python; a `runStreaming` process-group option is the upgrade path and needs operator approval (shared ts-runtime).

**Amendment (2026-12-03) — a spawned server is supervisable.** `KevServerOptions` gains
`onSpawn(child: { pid, exited })`, called once, synchronously, right after the child is spawned and
**before** readiness polling (which can take up to `readyTimeoutMs` = 600 s). Without it a consumer's
own supervisor could not record the child until `startKevServer` resolved, so a consumer crash in
that window orphaned an unrecorded process. It is never called for a reused server, for a failed
spawn, or for a spawn that reports no pid; an error it throws is swallowed, because supervision is
advisory and a consumer bug must not break startup. It reaches `kev-local` through the existing
`autoStart` spread, and direct `startKevServer` callers get it too. A consumer with its own
supervisor should still leave `autoStart` unset and run Kev itself (ADR-045 mode); the SIGKILL
ceiling above is unchanged. Task 0132.

**Detail:** `docs/design/kev-server-lifecycle.md`.

