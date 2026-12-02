---
name: Architecture
doc: 03_ARCHITECTURE
owns: HOW — module boundaries, data flow, runtime model, invariants, rationale-in-depth
authority: derived
version: 1.10.0
derived_from: [00_ADR, 01_PRD]
owner: Robin Min
updated_at: 2026-10-21
read_before: cross-package, seam, or schema work
edit_rules: 99 §6.4
sync: [T1]
---

# Architecture

## decision-clef (built 2026-10-09 — ADR-037)

`@gobing-ai/ts-decision-clef` implements `DecisionDriver.ask` through the
portable `APIClient.rawRequest` seam. The caller provides account/token and
injects the driver into DecisionMaker; a custom registry factory is optional.
The driver validates neutral questions plus provider limits, serializes one
batch request, selects a matching Workers AI route/body model, unwraps the
Cloudflare REST envelope, maps typed answers and validates their correspondence.
The factory makes no request and reads no process environment.

Runtime dependencies are `ts-ai-runner` for the contract, errors and shared
validators, and `ts-infra` for HTTP. Source-resolution paths include their
transitive source closure per ADR-004/ADR-012. Existing backend selectors and
registry built-ins do not change. Boundary rules prohibit reverse ai-runner
imports and Clef imports of the higher catalog layer.

**Request shape.** One `POST` to `/accounts/<accountId>/ai/run/@cf/cloudflare/<model>`
with `Authorization: Bearer` and a `{ model, state, questions }` body. `clef-flash`
is the default; the factory model is overridden per call by `ask({ model })`. Only
the two short selectors are accepted. Prompt-less questions fall back to the
question ID as the hosted `instructions` field. Manual redirects and an 8 MiB
response cap are per request, the timeout on the client; there is no retry loop.

**Strict JSON gate.** `state` and the mapped body are walked before
`JSON.stringify`: only nulls, strings, booleans, finite numbers, dense index-only
arrays and plain/null-prototype objects of enumerable data properties pass.
Cycles, `undefined`, function or symbol values, `BigInt`, sparse or
property-decorated arrays, accessors, hidden or symbol own keys, non-finite
numbers and non-plain object instances raise `DecisionRequestError` before any
transport — `JSON.stringify` alone would lose or coerce them. The request cap is
measured in UTF-8 bytes.

**Probability model.** Provider probabilities and `confidence` are preserved
verbatim; score stays an expected fractional value and `noul` carries a bare
probability with no synthetic confidence. Nothing argmaxes, rounds or resamples.

**Error mapping.** Configuration, request, auth, rate-limit (with a parsed
`Retry-After` hint), timeout (APIClient `APIError` with status 0), connection and
backend failures use the existing `DecisionError` classes. Public messages carry
the status and a generic category only — never the token, the serialized state,
request identifiers, upstream answer names or the raw upstream body. `Retry-After`
parses to nonnegative milliseconds, or to nothing when absent, unparseable or
beyond finite milliseconds.

**Invariants** (checkable):

- No file under `packages/ai-runner/src/**` imports `@gobing-ai/ts-decision-clef`, and the
  `ts-ai-runner` manifest lists it in no dependency field.
- No file under `packages/decision-clef/src/**` imports `@gobing-ai/ts-ai-decision`.
- The factory performs no I/O: construction validates options and builds one `APIClient`.
- Exactly one HTTP request per `ask`; the endpoint model and the body model always match.
- A `noul` answer carries a bare probability and no `confidence`.
- Errors never embed the API token, the serialized state, request identifiers or upstream response text.
- Tests are offline: `fetch` is injected into the real `APIClient`, so timeout, redirect
  and body-cap behavior is exercised rather than mocked away.

Local inference and multimodal input extensions are outside this implementation. Public shapes:
[Clef backend](design/decision-clef-backend.md).

## Decision consolidation (accepted design — ADR-043/ADR-044/ADR-045; not yet built)

Feature O4 moves the neutral decision contract out of `ts-ai-runner` and folds every backend into
`ts-ai-decision` as an embedded `DecisionProvider`. The dependency edge stays one-way
(`ts-ai-decision` → `ts-ai-runner`, used only by `llm-agent`), the hub remains the single
orchestration core, and the five per-backend packages below are retired on build. `laya-local` becomes a
structural port over a caller-loaded laya-ts predictor (no MLX bridge), and `kev-local` reuses the
TypeSafe wire against a caller-run Kev server; an opt-in `startKevServer`/`autoStart` can own that server (ADR-046, planned, [lifecycle](design/kev-server-lifecycle.md)). Shapes: [consolidation](design/ai-decision-consolidation.md).

## ai-decision (built 2026-10-03 — ADR-033)

`@gobing-ai/ts-ai-decision` turns the `ts-ai-runner` `DecisionMaker` into declarative, static
decision catalogs served by an in-process `DecisionHub` (`load`/`list`/`describe`/`decide`), with
makers picked by name from a `DecisionMakerRegistry` (built-ins plus consumer registrations). Surface
shapes: `docs/design/ai-decision-catalog.md`.

Dependencies run one way: `ts-ai-decision` → `ts-ai-runner` (neutral decision surface,
`createDecisionMaker`, `resolveApiKey`), → `ts-decision-fm` (hard dependency) and `ts-laya-mlx`
(optional, `"os": ["darwin"]`, loaded with a dynamic import on the first `laya-local` resolve —
ADR-041), injected as `createDecisionMaker({ driver })`, and → `ts-runtime`
(`parseStructuredConfig`, `FileSystem`). Since ADR-039 it also holds driver code of its own — the
TypeSafe driver (`@typesafe-ai/sdk`, the only package allowed to import it) and the agent-backed
`llm-agent` driver — and still imports no platform API outside the sanctioned seams. Catalogs are YAML only, follow the Jev
question shape (`type` / `instructions` / `criteria`), and template with `${params.<name>}`.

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
- `packages/ai-decision/src` does not statically import `@gobing-ai/ts-laya-mlx`. The only load is
  the dynamic import inside `resolveBundledLayaDriver`. A missing module throws `DecisionConfigError`
  with variable `LAYA_BACKEND` and does not reject `decide`.

## Decision backends (built 2026-10-19 — ADR-038/ADR-039)

Feature O1 reshapes the decision packages so `ts-ai-runner` holds only the provider-neutral contract
and every concrete backend sits outside it. Shapes: `docs/design/llm-agent-decision-backend.md`.

- `ts-ai-runner/src/decision` = types, errors, validators, `createDecisionMaker`, and the pure
  sampled-driver core (prompt rendering, enum options, answer parsing, ADR-030 frequency estimation).
  It imports no SDK and no workspace package.
- `ts-decision-fm` is an fm sampler over the core; `ts-ai-decision` holds the TypeSafe driver and the
  agent-backed `llm-agent` driver beside the catalog hub; `ts-laya-mlx`, `ts-decision-clef`,
  `ts-decision-gemini` (ADR-042), and `ts-decision-openai` (ADR-042) are standalone consumer-injected
  drivers.

Invariants (enforced by `.spur/rules/typescript/decision-boundaries.yaml`):

- No file outside `packages/ai-decision/src` imports `@typesafe-ai/sdk`; only
  `packages/ai-decision/src/typesafe-driver.ts` may (`no-typesafe-sdk-import-outside-ai-decision`).
- `packages/ai-runner/src/decision/sampled-driver.ts` imports nothing outside `./types` and `./errors`.
- No driver package (`decision-fm`, `decision-clef`, `decision-gemini`, `decision-openai`, `laya-mlx`) imports `@gobing-ai/ts-ai-decision`.
- The agent driver never runs an agent in the caller's working directory: every sample's `cwd` is a
  per-ask scratch directory removed when the ask settles.
- Every probability a sampled driver returns is a sample frequency over declared options; no driver
  asks the model for its own confidence.

## ai-runner

`@gobing-ai/ts-ai-runner` owns coding-agent shims, installation and health detection, prompt execution,
message storage, and team orchestration over `ts-runtime` process abstractions. Its batch-first
`DecisionMaker` validates question/answer correspondence for both TypeSafe and injected drivers.

## db

`@gobing-ai/ts-db` is the drizzle-free persistence facade: typed adapters and DAOs on the main export,
with schema construction and migrations isolated behind explicit subpaths.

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
## laya-mlx (ADR-027/ADR-028)

`@gobing-ai/ts-laya-mlx` is the local backend for the neutral decision surface: it answers
`choice` / `score` / `noul` questions on-device from the open-weight Laya multilingual checkpoint,
behind the same `DecisionDriver` seam that `ts-ai-runner` already exposes. It exists so a decision
costs no network round-trip and no API key, and so the seam introduced with the TypeSafe driver
carries a second, independently written backend.

**Dependency direction.** One edge only: `ts-laya-mlx` → `ts-ai-runner` (for the neutral types and
the error taxonomy). `ts-ai-runner` declares no dependency on `ts-laya-mlx` and imports nothing from
it at module scope; its named-backend selector resolves the local driver when a decision is first
asked (ADR-028). A boundary rule makes the invariant mechanically checkable.

**Execution model.** A long-lived worker process runs the vendored `laya-mlx` Python runtime,
which loads the checkpoint once and then answers batches over JSON lines on stdin/stdout. The
TypeScript side owns the protocol, the process lifecycle, and the translation to neutral answers;
it owns no numeric code. `ts-runtime`'s `ProcessExecutor.runStreaming()` is the only process seam
used, so the platform-API ownership rule (ADR-011/ADR-014) holds unchanged. Genuine MLX executes
the model, which is what keeps the package name honest. The same bridge shape is what any future
CLI-backed backend would reuse.

**Pipeline.** A `DecisionDriver.ask` call becomes one worker request carrying the state and the
question map in the shape the runtime already accepts. The worker tokenizes, builds the marked
sequence (state, then rendered options, one marker per option), collates the padded batch, runs the
model, divides per-question logits by the calibration temperature for that question type and option
count, softmaxes, and returns its own answer JSON. The TypeScript side maps that onto the neutral
answer shape — including dropping the `noul` confidence the reference computes but the neutral
contract deliberately does not carry — and translates failures into the decision error taxonomy.

**Model artifacts.** Resolution and caching are delegated to the worker's snapshot download, driven
by driver options: a default model id, an explicit local-path override that suppresses any fetch,
and a cache directory. Weights are never bundled into the tarball, which carries only the
Apache-2.0 licence and the upstream NOTICE.

**Invariants** (checkable):

- No file under `packages/ai-runner/src/**` imports `@gobing-ai/ts-laya-mlx`, and the `ts-ai-runner`
  manifest lists it in no dependency field.
- Process spawning inside `packages/laya-mlx/src/**` goes through `ts-runtime`'s `ProcessExecutor`;
  the package imports no `node:child_process` and calls no `Bun.spawn` directly.
- `packages/laya-mlx` produces neutral answer values only; a `noul` answer carries a bare
  yes-probability and no `confidence` field, matching the hosted driver.
- The published tarball contains no `.safetensors` or other weight artifact.
- Answers agree with the checkpoint's shipped 63-question validation fixture; the fixture, not a
  hand-written expectation, is the correctness reference.
- A missing interpreter, a missing runtime package, or an unsupported platform surfaces as a
  configuration error at construction — never as a raw spawn failure at ask time.

## decision-fm (built 2026-09-23 — ADR-029/ADR-030/ADR-031)

`@gobing-ai/ts-decision-fm` is the third backend for the neutral decision surface. It answers
`choice` / `score` / `noul` questions with Apple's on-device Foundation Model through the `fm`
command-line tool that ships with macOS 27, behind the same `DecisionDriver` seam as the TypeSafe
and Laya drivers. It exists so a decision costs no install, no key and no network on any macOS 27
Apple Silicon host.

**Dependency direction.** As for laya-mlx: `ts-decision-fm` → `ts-ai-runner` and `ts-runtime` only.
`ts-ai-runner` names the backend `fm-local` and resolves it by dynamic import when a decision is
first asked (ADR-028).

**Execution model.** No worker and no server. Each sample is one short-lived `fm respond --schema`
process run through `ts-runtime`'s `ProcessExecutor`. The driver renders the state and question map
into one prompt, and generates one object schema whose properties are the question keys, each
constrained to that question's labels, levels or yes/no. So one process answers the whole map for
one sample. Guided generation makes stdout schema-conformant JSON; the driver still validates it.

**Probability model.** `fm` exposes no log-probabilities, so the driver draws k samples, sequentially
by default, and counts outcomes (ADR-030). Probabilities are label frequencies, and `confidence` is
normalized entropy over that empirical distribution. Latency is linear in k.

**Guards.** Before sampling, `fm count-tokens` checks the rendered prompt against a token budget
below the model's ~8K context. The host platform and `fm available --model system` are checked once
per driver. Guardrail refusals, context overflow, model unavailability and schema mismatches become
decision errors, never answers.

**`fm` as an agent.** Separately, `ts-ai-runner` gains an `fm` shim marked text-only and left out
of automatic selection (ADR-031). The shim and the driver share no code: the shim builds argv for
the generic runner, and the driver owns its own decision prompt and schema.

**Invariants** (checkable):

- No file under `packages/ai-runner/src/**` imports `@gobing-ai/ts-decision-fm`, and the
  `ts-ai-runner` manifest lists it in no dependency field.
- Process spawning inside `packages/decision-fm/src/**` goes through `ProcessExecutor`; no
  `node:child_process`, `Bun.spawn` or `process.env` access.
- No prompt or schema the driver emits requests a confidence, probability or certainty field from
  the model.
- Every generated object schema carries `x-order` listing all of its properties.
- A `noul` answer carries a bare probability and no `confidence`.
- Tests run green on Linux with no `fm`; live-model tests run only when the host passes the
  capability check.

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
