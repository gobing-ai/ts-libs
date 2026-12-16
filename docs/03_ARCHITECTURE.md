---
name: Architecture
doc: 03_ARCHITECTURE
owns: HOW — module boundaries, data flow, runtime model, invariants, rationale-in-depth
authority: derived
version: 1.12.0
derived_from: [00_ADR, 01_PRD]
owner: Robin Min
updated_at: 2026-12-15
read_before: cross-package, seam, or schema work
edit_rules: 99 §6.4
sync: [T1]
---

# Architecture

## Decision plane (built 2026-12-02 — ADR-043/ADR-044/ADR-045)

`ts-ai-decision` owns the whole decision plane: the neutral contract, every embedded provider, the
maker registry and the catalog hub. `ts-ai-runner` no longer exports a decision symbol.

- **Contract.** `packages/ai-decision/src/contract/` holds the neutral types, the error taxonomy,
  question/answer validators and the pure sampled-driver core (prompt rendering, enum options, answer
  parsing, ADR-030 frequency estimation). `DecisionProvider` is the one seam (`ask`, optional
  `askWithMeta`/`dispose`); `DecisionDriver` is its deprecated alias. `createDecisionMaker({ provider })`
  builds the facade, and supplying neither `provider` nor the deprecated `driver` is a caller error.
- **Providers.** `packages/ai-decision/src/providers/` holds eight providers behind that seam:
  `typesafe` (vendor SDK, the only SDK import in the workspace), `kev-local` (the TypeSafe recipe
  against a caller-run or opt-in library-managed Kev server, ADR-045/046), `llm-agent` (samples any
  installed coding agent through `ts-ai-runner`), `fm-local` (Apple `fm` over one-shot processes),
  `laya-local` (a structural port over a caller-loaded laya-ts agent, or a self-loading form over an exported ONNX directory backed
  by the vendored `src/vendor/laya-ts/` tree), and the hosted `clef`, `gemini`, `openai` REST
  providers over
  `ts-infra`'s `APIClient`.
- **Registry.** `DecisionMakerRegistry` pre-registers those eight names in `BUILTIN_MAKER_NAMES` order
  as lazy factories with a typed `providerOptions` bag plus an injectable env (`providerOptions` wins,
  then the documented env variable). No factory runs — and no env is read — before the first `resolve`.
- **Hub.** `DecisionHub` serves declarative catalogs unchanged: ordered maker chains, shadow asks,
  fallback classification (`no-backend` for a construction failure or a `DecisionConnectionError`,
  `timeout`, else `error`), and always a declared fallback rather than a rejection.

Runtime dependencies are `ts-ai-runner` (only `providers/llm-agent.ts` and `providers/fm`'s executor
seam), `ts-infra` (hosted REST), `ts-runtime` (env, paths, process executor), the pinned TypeSafe SDK
and `zod`. Shapes: [consolidation](design/ai-decision-consolidation.md); surfaces:
[ai-decision README](../packages/ai-decision/README.md).

Invariants (enforced by `.spur/rules/typescript/decision-boundaries.yaml`):

- No file outside `packages/ai-decision/src/providers/**` imports `@typesafe-ai/sdk`.
- `packages/ai-decision/src/contract/**` imports no provider, hub or registry module.
- No file under `packages/ai-runner/src/**` imports `@gobing-ai/ts-ai-decision`.
- `packages/ai-decision/src/providers/fm/**` uses `ts-runtime`'s `ProcessExecutor`, never a raw spawn.
- The agent provider never runs an agent in the caller's working directory: every sample's `cwd` is a
  per-ask scratch directory removed when the ask settles.
- Every probability a sampled provider returns is a sample frequency over declared options; no provider
  asks the model for its own confidence.

## ai-decision (built 2026-10-03 — ADR-033)

`@gobing-ai/ts-ai-decision` serves declarative, static decision catalogs through an in-process
`DecisionHub` (`load`/`list`/`describe`/`decide`), with makers picked by name from a
`DecisionMakerRegistry` (eight built-ins plus consumer registrations). Since ADR-043 it also owns the
contract and every provider (see [Decision plane](#decision-plane-built-2026-12-02--adr-043adr-044adr-045)).
Surface shapes: `docs/design/ai-decision-catalog.md`; package surfaces:
[ai-decision README](../packages/ai-decision/README.md).

Catalogs are YAML only, follow the Jev question shape (`type` / `instructions` / `criteria`), and
template with `${params.<name>}`.

Invariants:

- A catalog is validated completely at load, and a failing catalog registers nothing. The fallback
  must sit in the answer vocabulary, every `${...}` must be `${params.<declared or instructions>}`
  (never `${env.*}`), defaults must match their types, ids must be unique across the hub, and every
  `maker` name must be registered when the catalog enters a hub.
- `decide` asks one question per call and never rejects because of the backend. Failures and low
  confidence resolve to the declared fallback with `source: 'default'` and a closed `reason`, and
  every failure reason carries the caught cause as `error: { name, message }` (ADR-040).
- Caller mistakes (unknown id, invalid input, unregistered per-call maker) throw named errors before
  any backend call.
- Every resolved maker's answers are validated against the rendered request inside `DecisionHub.decide`
  — directly registered makers included — before the confidence gate; a malformed answer resolves to the
  declared fallback with `reason: 'error'`, never to an accepted answer.
- Maker precedence: per-call `maker` → decision `maker` → catalog `defaults.maker` → hub
  `defaultMaker` (`typesafe`). Each of those may be a name or an ordered chain (`MakerRef`): the hub
  asks the chain in order and advances only on a backend failure, so a `low-confidence` answer stops
  it; an exhausted chain returns the last failure and reports `attempts` (ADR-040).
- A decision or a call may name a `shadow`: one maker asked concurrently on the identical request and
  reported as `result.shadow`, never served and never able to reject `decide` (ADR-040).
- Registry factories run lazily and are memoised on success, so `list`/`describe` never touch a
  backend, and makers a chain or shadow never reached stay unbuilt.
- A built-in whose credential is missing from both `providerOptions` and the injected env throws a
  `DecisionConfigError` from its factory, which `decide` reports as `reason: 'no-backend'`.

## ai-runner

`@gobing-ai/ts-ai-runner` owns coding-agent shims, installation and health detection, prompt execution,
message storage, and team orchestration over ``ts-runtime`` process abstractions. It exports no decision
symbol since ADR-043; the decision plane lives in `ts-ai-decision`.

## db

`@gobing-ai/ts-db` exposes the adapter factory, typed DAOs, and migration APIs from the main export.
Concrete adapters use the `/bun-sqlite` and `/d1` subpaths. Schema construction uses `/schema`.

## dual-workflow-engine

`@gobing-ai/ts-dual-workflow-engine` combines state-machine transitions, transition-flow action graphs, and static dependency-DAG scheduling with persistence seams, lifecycle events, and resumable run state.

The DAG driver (ADR-034) admits completion-driven, not wave-based: each node is reserved `running`
synchronously exactly once, and its full execution chain — condition/guard, action, awaited audit,
terminal `__dag__` branch write — settles before dependents are admitted, while unrelated in-flight
nodes keep running. A thrown guard/persistence exception, fail-policy result, or pause result latches
stop-admission immediately; every admitted node drains before `RunLifecycle` finalizes the run.
Exactly one rejection reason is rethrown with its original identity; multiple reasons throw an
`AggregateError(errors, 'DAG node execution failed')` in node declaration order (`undefined`
retained); a coordinator failure appends its reason last. Exceptions outrank fail results, which
outrank pauses; readiness/skip propagation runs to a fixed point, and unresolved pending nodes still
fail as `dag-unreachable-nodes`.

DAG recovery is ledger-based: fresh runs checkpoint an initial anchor before node work, and each
done/paused node's accepted variable delta is durable in the `__dag__` ledger namespace. Resume
restores statuses, variables (workflow defaults → snapshot baseline → topologically merged ledger
deltas → caller `options.vars`; malformed stored deltas fail loudly), and distinct-node
`transitionsTaken` without replaying completed actions — interrupted runs need no prior pause. A
pause node's action, audit, and branch record complete before the run pauses; each resume
acknowledges exactly one paused node (`skip-enter`) or re-executes a marked node once
(`rerun-enter`), and every previously unfinished action node requires its own `resumeRerun: true`
(ADR-025 modes, enforced before ownership claim and in direct-driver resume).

HITL actions, automatic-mode policy, evidence gathering, and DecisionMaker responder wiring belong
in consuming applications such as Spur (ADR-026). The engine exposes the neutral `HitlResponder`
contract and never imports ai-runner. Action audit completion precedes routing; pause snapshots
retain variables, transition counts and the last action's `ok` bit without copying raw result data.

A run may also begin at a declared state/node instead of the definition's entry point:
`WorkflowRunOptions.startState` starts a **fresh** run there — no snapshot, no `resumeMode`, the start
state's action executes — opt-in per state via `startable: true`, with every other target refused by
`WorkflowService.run` before the run row exists (ADR-035). Resume semantics stay owned by `resumeRun`
and `resumeRerun`; the two paths are deliberately independent.

States may also carry presentation-only `display` metadata (`phase`, optional `phaseTitle`, `title`,
`show: 'plan' | 'on-entry'`): accepted and preserved by the strict definition schemas, never read at
run time — plan/UI generators are the consumers (ADR-036).

## infra

`@gobing-ai/ts-infra` is the infrastructure backbone — typed event bus, structured logger,
OpenTelemetry instrumention, API client, queue/scheduler contracts, and a plugin-driven
application bootstrap.

### Package layout

```
src/
├── application/           ← Plugin-driven DI bootstrap (portable core)
│   ├── index.ts               runApplication — deterministic startup → shutdown
│   ├── types.ts               ApplicationBootstrapOptions, ApplicationRuntime, …
│   └── plugins/
│       ├── types.ts           Plugin, PluginHost interface (runtime-neutral)
│       ├── host.ts            PluginHost class — insertion-ordered, fail-fast/soft
│       └── builtins.ts        Built-in service plugins (logger, telemetry, scheduler, …)
├── application-node.ts    ← Node/Bun convenience bootstrap (subpath)
├── event-bus/             ← Typed EventBus<TEvents> with sync/async dispatch
├── telemetry/             ← OTel SDK, metrics, tracing, SQL sanitizer, OTLP exporter
├── scheduler/             ← SchedulerAdapter contract, factory, noop, Node/CF adapters
├── job-queue/             ← JobQueue + QueueConsumer interfaces, DB-backed impl
├── logger.ts              ← LogTape-backed structured logger
└── api-client.ts          ← Typed HTTP client with OTel auto-instrumentation
```

### Subpath strategy (ADR-014)

The main barrel (`.`) stays portable — no `node:*`, no filesystem, no platform-specific
adapters. Runtime-specific wiring lives behind explicit subpaths:

| Subpath                    | What it adds                                                       |
|----------------------------|-------------------------------------------------------------------|
| `./application`            | Portable `runApplication`                                         |
| `./application-node`       | YAML config, file log sink, Bun SQLite, Node OTel, Node scheduler |
| `./job-queue-db`           | DB-backed job queue + consumer (depends on `@gobing-ai/ts-db`)    |
| `./otel-node`              | `initNodeTelemetry` / `shutdownNodeTelemetry` for OTLP export     |
| `./scheduler-node`         | `NodeSchedulerAdapter` (interval + real five-field cron, local time)  |
| `./scheduler-cloudflare`   | `CloudflareSchedulerAdapter` (Workers Cron Trigger)                |

**Scheduler ownership ([Spur task 0734](https://github.com/gobing-ai/spur/blob/main/docs/tasks4/0734_configurable-scheduler-jobs-interval-real-cron-in-ts-libs-ad.md)).** The `NodeSchedulerAdapter` preserves the three legacy
interval cadences (a positive ms string, `* * * * *`, and the step-N wildcard form) and adds real
five-field cron evaluated in local wall-clock time with self-rescheduling `setTimeout` (no overlap,
missed occurrences skipped, delays beyond the platform timer maximum chunked). The cron grammar
lives in the internal `scheduler/cron.ts` seam shared with `application-node.ts`, which validates
`bootstrap.scheduler.jobs` (`SchedulerJobConfig`: non-empty `name`/`command` plus exactly one of
`intervalMinutes` or a cron string) before the user `start` callback. `runNodeApplication` owns
scheduler lifecycle and job validation; the consuming application binds a job's `command` to its
own handler — ts-infra never executes it directly.

### Application bootstrap — lifecycle

Startup is a deterministic A→Z fan-out driven by the `PluginHost`:

```
register: logger → telemetry → [user plugins] → user-callback → scheduler
execute:  loadAll() → startAll()                              ← failFast services rethrow
```

Shutdown is the reverse fan-out, carrying an optional stop `reason`:

```
stopAll(reason) → unloadAll(reason)   ← reverse registration order, fail-soft
```

Services that the bootstrap *creates* (Node subpath: Bun SQLite adapter, Node OTel
exporter) are closed automatically via their plugin's `onStop`. Services the caller
*injects* (`services.db`, `services.logger`, `services.events`) are caller-owned —
the bootstrap never closes them. `stop()` is idempotent.

### Key architectural decisions

| Decision                                          | Rationale                                                                 |
|---------------------------------------------------|---------------------------------------------------------------------------|
| Plugin host non-generic (`EventBus<EventMap>`)    | `EventBus` is invariant in `TEvents`; plugins need only the base contract |
| Teardown reason typed as `string` on core         | Plugin core stays runtime-neutral; `ApplicationStopReason` assignable     |
| Caller-injected DB not closed by bootstrap        | One rule: close what you create, never close what you were handed         |
| `loadAll` fail-fast, start/stop/unload fail-soft  | Load is precondition validation (must abort); start/stop is best-effort   |
## llm-jsonl-importer

`@gobing-ai/ts-llm-jsonl-importer` provides source-neutral JSONL ingestion, mapping, redaction, hashing,
and persistence for LLM-agent history exports. Import runs accept a cooperative `AbortSignal`
([Spur feature A21](https://github.com/gobing-ai/spur/blob/main/docs/features/A21_reusable-execution-deadlines-and-unlimited-jobs.md) / [Spur ADR-112](https://github.com/gobing-ai/spur/blob/main/docs/00_ADR.md)): cancellation is observed at safe boundaries only — in-flight batches settle
atomically before the run rejects with `ImportCancelledError`, no invocation-owned write lands after
settlement, and incremental resume continues from the last committed checkpoint. The containing
process remains the hard fallback for blocking synchronous work.

## rule-engine

`@gobing-ai/ts-rule-engine` owns constraint schemas, configuration loading, rule evaluation, fixers,
formatters, and host/persistence extension seams. Its `verifyRuleFixtures` export loads a physical rule
file and asserts each declared fixture case through the real `RuleEngine` — an `exit-code` rule on the
recorded process status against its `successCode`, every other evaluator on violation findings — so a
fixture that stops firing fails instead of passing silently. The repository adapter
`scripts/verify-rule-fixtures.ts` stages each case into a scratch workdir and runs as part of the
post-check gate (ADR-006).

## runtime

`@gobing-ai/ts-runtime` owns platform detection, `FileSystem`, `ProcessExecutor`, config loading,
path utilities, and optional process inventory.

### Process execution + registry (spur#0264)

- **`ProcessExecutor`** — canonical spawn contract (`run` / `runStreaming`). Concrete Node/Bun impl:
  `NodeProcessExecutor` (execa + `Bun.spawn`). Obtained via `RuntimeFactory.createProcessExecutor`.
- **`ProcessRegistry`** (optional, additive) — in-process list/subscribe of **all** executor
  invocations with minimum metadata (`ProcessExecution`: id, command/args, timestamps, source,
  optional team/agent, exit info). Default impl: `InMemoryProcessRegistry` /
  `createInMemoryProcessRegistry()`.
- Inject the same registry into every executor that should appear in one watch list
  (`ProcessExecutorConfig.registry`). No registry ⇒ prior behavior unchanged.
- Not durable across restarts; retention capped (default 1000). Cloudflare has no process execution.
- **Owned deadline containment (Spur A21)** — on Unix a finite `timeout` or abort `signal` puts the run
  under one executor-owned process-group escalation (group `SIGTERM` → `killGraceMs` grace →
  group `SIGKILL`), so completion reaps descendants that outlive the leader while holding pipes
  or locks; `timeout: null` is explicit unlimited and invalid values are rejected before spawn.
  Semantics: `packages/runtime/README.md` (“Deadlines, cancellation, and process-group containment”).

## utils

`@gobing-ai/ts-utils` is the zero-dependency base layer for errors, output, API responses, cursors,
dates, origins, access roles, and object helpers.

## browser-automation

`@gobing-ai/ts-browser-automation` (ADR-032) provides reusable Playwright persistent-profile
browser sessions — one headed sign-in into a dedicated `profileDir`, then headless reuse from
later automation. Surface shapes: `docs/design/browser-profile-sessions.md`.

`packages/browser-automation/src/launcher.ts` is a single-module adapter seam and the sanctioned
platform-API exception (ADR-011 addendum): it alone may use `node:fs/promises` and the runtime-lazy
`import('playwright')`. Every other module routes generic path and existence work through
`ts-runtime`. Playwright is a required peer `^1.55.0`, so the package is Node/Bun-only and the
consumer owns the browser install.

Invariants:

- No module has a browser side effect at import time (`sideEffects: false`); the default launcher is
  constructed on first use.
- Authentication is established only by a caller-owned `isAuthenticated(page)` predicate, never by
  profile-directory existence; a headless launch against a missing profile fails.
- A profile directory is created owner-only (`0o700`) or adopted in place — never moved,
  re-permissioned, or deleted — and its contents are never copied, logged, or exported.
- One process per profile: Chromium's singleton lock surfaces as a typed `BrowserProfileBusyError`
  instead of being swallowed or retried.
- No app-specific defaults (channel registry, site selectors, credential store, profile path).
