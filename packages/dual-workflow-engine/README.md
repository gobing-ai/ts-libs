# @gobing-ai/ts-dual-workflow-engine

State-machine, transition-flow, and static-dependency-DAG workflow runtime with pluggable action runners, guard runners, trust-gated extension loading, memory or database persistence, and rich observability.

## What It Provides

`ts-dual-workflow-engine` runs declarative workflows in three execution modes:

| Mode | Use When |
|------|----------|
| `state-machine` | A run owns one current state and chooses the next state by evaluating ordered transition guards |
| `transition-flow` | A run moves through nodes and edges in a DAG-like flow, executing node actions as it advances |
| `dag` | A run dispatches nodes as their declared `dependsOn` prerequisites complete; the graph must be acyclic (ADR-034) |

The package exposes:

### Runners & Host

| Export | Purpose |
|--------|---------|
| `WorkflowService` | High-level loader and runner for all three workflow kinds |
| `StateMachineDriver` | Direct state-machine execution |
| `TransitionFlowDriver` | Direct transition-flow execution |
| `DagDriver` | Direct static dependency-DAG execution |
| `WorkflowEngineHost` | Capability registry for action runners and guard runners |
| `createDefaultWorkflowEngineHost()` | Creates a host with built-in `note`, `shell`, `event.emit`, `always`, `never`, and `action-ok` capabilities |

### Built-in Actions & Guards

| Export | Purpose |
|--------|---------|
| `NoteActionRunner` | Records a note in result data and emits `workflow.hitl.note` |
| `ShellActionRunner` | Shell command backed by `@gobing-ai/ts-runtime` `ProcessExecutor`. Options: `command` alone (run via `sh -c`) or `command` + `args` (direct argv, no shell), optional `cwd`, optional `timeout` (positive milliseconds; expiry ⇒ action error `Shell action timed out after <n>ms` and, on shell guards, `passed: false` with `report.timedOut: true`), optional `env` (merged; template refs bind as `${__WF_<n>}` so values never transit the command line) |
| `EventEmitActionRunner` | Emits `workflow.custom` events for user-defined observability |
| `always` guard | Always passes |
| `never` guard | Always rejects |
| `action-ok` guard | Passes when the last action succeeded (`lastActionResult?.ok === true`) |

### Persistence

| Export | Purpose |
|--------|---------|
| `MemoryWorkflowPersistenceAdapter` | In-memory persistence for tests and short-lived runs |
| `DbWorkflowPersistenceAdapter` | DB-backed persistence over `@gobing-ai/ts-db` with atomic `commitTransition` (ADR-020) |
| `applyWorkflowEngineSchema()` | Installs the package-owned DB schema (idempotent; safe to call before every write) |
| `WORKFLOW_ENGINE_SCHEMA_SQL` | Raw SQL DDL for the 5 workflow engine tables |

### Configuration & Validation

| Export | Purpose |
|--------|---------|
| `loadWorkflowDef()` / `loadWorkflowDefFromText()` | YAML/JSON workflow loading and validation |
| `validateWorkflowDef()` | Semantic invariant checking beyond Zod schema |
| `StateMachineWorkflowDefSchema` / `TransitionFlowWorkflowDefSchema` / `DagWorkflowDefSchema` / `WorkflowDefSchema` / `WorkflowExtensionsSchema` | Zod schemas for workflow definition validation |
| `ActionDefSchema` / `GuardDefSchema` | Zod schemas for action and guard definitions |

### Extensions

| Export | Purpose |
|--------|---------|
| `loadWorkflowExtensionsIntoHost()` | Trust-gated extension module loading for actions and guards |
| `collectWorkflowExtensions()` | Map a YAML `extensions` block to `WorkflowExtensionRef[]` (no import) |
| `WorkflowExtensions` / `WorkflowExtensionRef` / `LoadWorkflowExtensionsOptions` / `WorkflowExtensionKind` | Extension block and loading types |

### Runtime

| Export | Purpose |
|--------|---------|
| `RunLifecycle` | Shared run bookkeeping: identity, persistence sequencing, OTel spans, structured logging, and optional event bus emission |
| `mergeVars()` / `mergeSetVars()` | Variable merging with run-override semantics |
| `resolveTemplates()` / `resolveTemplateString()` | `${...}` template resolution in options objects |
| `runtimeBuiltins()` | Injects runtime template values (`workflow`, `runId`, `state`, `iteration`, etc.) |
| `allowedEnv()` | Environment allowlist projection over `process.env` |
| `resolveOnErrorPolicy()` | Resolves effective `OnErrorPolicy` from action, workflow default, and run options |

### Types & Errors

| Export | Purpose |
|--------|---------|
| `WorkflowEngineEvents` | Typed event map — all events prefixed `workflow.` |
| `OnErrorPolicy` | Type: `'fail' | 'continue'` |
| `HitlRequest` / `HitlAnswer` / `HitlResponder` | Human-in-the-loop interaction contracts (interfaces only; no implementation) |
| `FSMError` / `WorkflowValidationError` / `RunCollisionError` | Structured error classes |
| `ActionRunner` / `GuardRunner` / `WorkflowDef` / `WorkflowRunResult` … | Type-only exports for all domain types |

## DB Schema

The engine owns 5 tables. `applyWorkflowEngineSchema()` installs them idempotently (all `CREATE TABLE IF NOT EXISTS`). The schema applies every write path (`createRun`, `loadRun`, `listRuns`) so late-schema callers always find the tables.

```mermaid
erDiagram
    runs {
        TEXT id PK "run identifier (caller-provided or auto-generated)"
        TEXT workflow_name "human-readable workflow name"
        TEXT mode "'state-machine' or 'transition-flow'"
        TEXT status "NOT NULL — 'running'|'done'|'failed'"
        TEXT agent "agent identifier"
        TEXT started_at "ISO 8601 timestamp"
        TEXT completed_at "ISO 8601, null until terminal"
        TEXT metadata_json "JSON object, defaults '{}'"
        INTEGER created_at "epoch ms"
        INTEGER updated_at "epoch ms"
    }

    phase_runs {
        TEXT id PK "composite key: {runId}:phase:{phase}:{uuid}"
        TEXT run_id FK "references runs.id"
        TEXT phase "state or node id"
        TEXT status "NOT NULL — 'running'|'done'|'failed'"
        TEXT started_at "ISO 8601, nullable"
        TEXT completed_at "ISO 8601, nullable"
        INTEGER created_at "epoch ms"
        INTEGER updated_at "epoch ms"
    }

    transition_runs {
        TEXT id PK "composite key: {runId}:transition:{from}:{to}:{uuid}"
        TEXT run_id FK "references runs.id"
        TEXT from_state "source state/node id"
        TEXT to_state "target state/node id"
        TEXT trigger "guard kind or null for unconditional"
        TEXT status "NOT NULL — always 'done'"
        INTEGER created_at "epoch ms"
        INTEGER updated_at "epoch ms"
    }

    workflow_states {
        TEXT id PK "composite key: {runId}:state:{state}:{uuid}"
        TEXT run_id FK "references runs.id"
        TEXT state "state or node id"
        TEXT data_json "serialized workflow data"
        INTEGER created_at "epoch ms"
        INTEGER updated_at "epoch ms"
    }

    action_runs {
        TEXT id PK "UUID"
        TEXT run_id FK "references runs.id"
        TEXT node "state or node id where the action executed"
        TEXT kind "action kind string"
        TEXT status "NOT NULL — 'running'|'done'|'failed'"
        INTEGER duration_ms "wall-clock ms, populated on finalize"
        INTEGER ok "1 for success, 0 for failure, null until finalize"
        TEXT result_json "serialized action result, null for noop"
        TEXT started_at "ISO 8601, nullable"
        TEXT completed_at "ISO 8601, nullable"
        INTEGER created_at "epoch ms"
        INTEGER updated_at "epoch ms"
    }

    runs ||--o{ phase_runs : "has"
    runs ||--o{ transition_runs : "has"
    runs ||--o{ workflow_states : "has"
    runs ||--o{ action_runs : "has"
```

## Architecture

`WorkflowService` loads a `WorkflowDef` and dispatches on `workflow.kind` to one of three drivers:

| `kind` | Driver | Execution model |
|--------|--------|-----------------|
| `state-machine` | `StateMachineDriver` | One current state; ordered transition guards choose the next state |
| `transition-flow` | `TransitionFlowDriver` | Single-cursor node/edge walk; declared fork/join regions run branches concurrently |
| `dag` | `DagDriver` | Nodes dispatch as their `dependsOn` prerequisites settle; acyclic only (ADR-034) |

Structured parallel nodes declare `branches` and a `join` target. Branches keep isolated variable
deltas; paused branches resume from their saved node without replaying completed siblings. With
`failurePolicy: 'collect'`, the join action runs with merged outputs before aggregate failure is
recorded; `fail-fast` cancels active siblings. Branch checkpoints and join commits use the run's
owner-attempt fence. `saveBranchFinalize` accepts an optional checkpoint with `parallelNode`, `node`,
and `ownerAttempt`; `commitJoin` accepts optional owner-attempt, transition-count and collected-failure
arguments. Collected failure is preserved across restart at the join.

DAG nodes publish completion and string variable deltas only after their action audit and terminal
ledger write settle. Recovery uses the `__dag__` ledger: completed actions stay completed, and
`transitionsTaken` counts distinct done/paused nodes without counting acknowledgements or replays twice.
Recovered variables merge in this order: workflow defaults, snapshot baseline, completed-node deltas
in stable topological order (declaration order breaks ties), then caller overrides. Live sibling
collisions follow durable completion order. A pause action completes before acknowledgement;
`skip-enter` acknowledges it once, while `rerun-enter` requires that node's `resumeRerun: true` marker.
Every previously unfinished action needs its own marker for replay. Recovery is at least once for
action effects not yet durably recorded; stop or reconcile the previous owner before resuming.

All three delegate run identity, persistence sequencing, and observability to `RunLifecycle`:

```
       ┌───────────────────────────────────────┐
       │           RunLifecycle                 │
       │  • run identity (runId)                │
       │  • persistence (createRun, savePhase,  │
       │    saveTransition, finalizeRun)        │
       │  • OTel span + structured logging      │
       │  • event bus emission (opt-in)         │
       └───────────────┬───────────────────────┘
                       │
          ┌────────────┼────────────┐
          ▼            ▼            ▼
   ┌──────────┐ ┌──────────┐ ┌──────────┐
   │Persistence│ │  Host    │ │ Variables│
   │ Adapter  │ │ (actions │ │ (merge,  │
   │ (memory  │ │ + guards)│ │ resolve) │
   │  or DB)  │ │          │ │          │
   └──────────┘ └──────────┘ └──────────┘
```

### State-Machine Step Execution

The state-machine driver runs a loop until reaching a terminal state, failure, or iteration bound. Each iteration:

1. Persists the state snapshot and marks its phase `running`
2. Executes the state's `onEnter` actions in declaration order
3. Checks for early termination (action `terminal: true` or terminal state with no outbound transitions)
4. Evaluates transition guards in declaration order; picks the first passing one
5. Executes the state's `onExit` actions
6. Persists the transition and moves to the target state

If an action fails and the resolved `onError` policy is `'fail'` (default), the run stops immediately with
`status: 'failed'`. When `'continue'`, a non-fatal warning is logged via `RunLifecycle.warnActionFailed()`
and the run advances to the next guard evaluation or transition.

```mermaid
sequenceDiagram
    participant Caller
    participant SM as StateMachineDriver
    participant RL as RunLifecycle
    participant P as PersistenceAdapter
    participant H as WorkflowEngineHost

    Caller->>SM: run(workflow, options)
    SM->>RL: RunLifecycle.run(name, mode, deps, options, loop)

    rect rgb(240, 248, 255)
        Note over RL,P: RunLifecycle bootstrap
        RL->>RL: generate runId (or use caller-provided)
        RL->>P: createRun(runRecord)
        P-->>RL: ok
        RL->>SM: invoke loop(lifecycle)

        loop Each state
            SM->>RL: enter(stateId, transitionsTaken, persist=true)
            RL->>P: saveWorkflowState(stateId, data)
            RL->>P: savePhase(stateId, 'running')

            alt state has onEnter actions
                SM->>SM: resolveTemplates(action.options)
                SM->>SM: runtimeBuiltins(workflow, state, runId, n, mode)
                SM->>H: runAction(kind, resolvedOptions, context)
                H-->>SM: ActionResult { ok, terminal?, error? }
                alt action failed
                    SM->>RL: fail(stateId, n, error)
                    RL->>P: savePhase(stateId, 'failed')
                    RL->>P: finalizeRun(runId, 'failed')
                    RL-->>SM: WorkflowRunResult { status: 'failed' }
                    SM-->>Caller: failed result
                else action marked terminal
                    SM->>RL: done(stateId, n)
                    RL->>P: savePhase(stateId, 'done')
                    RL->>P: finalizeRun(runId, 'done')
                    RL-->>SM: WorkflowRunResult { status: 'done' }
                    SM-->>Caller: done result
                end
            end

            alt terminal state or no outbound transitions
                SM->>RL: done(stateId, n)
                RL->>P: savePhase(stateId, 'done')
                RL->>P: finalizeRun(runId, 'done')
                RL-->>SM: WorkflowRunResult { status: 'done' }
                SM-->>Caller: done result
            end

            SM->>H: evaluateGuard(guard.kind, guard.options, context)
            H-->>SM: true | false
            alt no guard passes
                SM->>RL: fail(stateId, n, 'no-passing-transition')
                RL-->>SM: failed result
                SM-->>Caller: failed result
            end

            alt state has onExit actions
                SM->>H: runAction(kind, resolvedOptions, context)
                H-->>SM: ActionResult
            end

            SM->>RL: commitHop(from, to, trigger, transitionsTaken, phase?)
            Note right of RL: atomic batch: transition + state + phase (ADR-020)
            SM->>SM: transitionsTaken += 1

            alt iteration bound exceeded
                SM->>RL: fail(stateId, n, 'iteration-bound-exceeded')
                RL-->>SM: failed result
                SM-->>Caller: failed result
            end
        end
    end
```

### Transition-Flow Step Execution

The transition-flow driver iterates through nodes and edges until reaching a terminal node, failure, or iteration bound. Each iteration:

1. Persists the node snapshot and marks its phase `running`
2. Executes the node's action (if configured)
3. Checks for early termination (action `terminal: true` or terminal node with no outgoing edges)
4. Evaluates edge conditions in declaration order; picks the first passing edge (or unconditionally follows an edge with no condition)
5. Persists the edge transition and moves to the target node

```mermaid
sequenceDiagram
    participant Caller
    participant TF as TransitionFlowDriver
    participant RL as RunLifecycle
    participant P as PersistenceAdapter
    participant H as WorkflowEngineHost

    Caller->>TF: run(workflow, options)
    TF->>RL: RunLifecycle.run(name, mode, deps, options, loop)

    rect rgb(255, 248, 240)
        Note over RL,P: RunLifecycle bootstrap
        RL->>RL: generate runId (or use caller-provided)
        RL->>P: createRun(runRecord)
        P-->>RL: ok
        RL->>TF: invoke loop(lifecycle)

        loop Each node
            TF->>RL: enter(nodeId, transitionsTaken, persist=true)
            RL->>P: saveWorkflowState(nodeId, data)
            RL->>P: savePhase(nodeId, 'running')

            alt node has action
                TF->>TF: resolveTemplates(action.options)
                TF->>TF: runtimeBuiltins(workflow, node, runId, n, mode)
                TF->>H: runAction(kind, resolvedOptions, context)
                H-->>TF: ActionResult { ok, terminal?, error? }
                alt action failed
                    TF->>RL: fail(nodeId, n, error)
                    RL->>P: savePhase(nodeId, 'failed')
                    RL->>P: finalizeRun(runId, 'failed')
                    RL-->>TF: WorkflowRunResult { status: 'failed' }
                    TF-->>Caller: failed result
                else action marked terminal
                    TF->>RL: done(nodeId, n)
                    RL->>P: savePhase(nodeId, 'done')
                    RL->>P: finalizeRun(runId, 'done')
                    RL-->>TF: WorkflowRunResult { status: 'done' }
                    TF-->>Caller: done result
                end
            end

            alt terminal node or no outgoing edges
                TF->>RL: done(nodeId, n)
                RL->>P: savePhase(nodeId, 'done')
                RL->>P: finalizeRun(runId, 'done')
                RL-->>TF: WorkflowRunResult { status: 'done' }
                TF-->>Caller: done result
            end

            alt edge has condition
                TF->>H: evaluateGuard(condition.kind, condition.options, context)
                H-->>TF: true | false
                alt no condition passes
                    TF->>RL: fail(nodeId, n, 'no-passing-edge')
                    RL-->>TF: failed result
                    TF-->>Caller: failed result
                end
            else edge is unconditional
                Note over TF: proceed immediately
            end

            TF->>RL: commitHop(from, to, trigger, transitionsTaken, phase?)
            Note right of RL: atomic batch: transition + state + phase (ADR-020)
            TF->>TF: transitionsTaken += 1

            alt iteration bound exceeded
                TF->>RL: fail(nodeId, n, 'iteration-bound-exceeded')
                RL-->>TF: failed result
                TF-->>Caller: failed result
            end
        end
    end
```

## Installation

```bash
bun add @gobing-ai/ts-dual-workflow-engine @gobing-ai/ts-db
```

Use `@gobing-ai/ts-db` only when you need durable workflow history. Memory persistence has no database requirement.

## State Machine Example

```ts
import {
    MemoryWorkflowPersistenceAdapter,
    StateMachineDriver,
    WorkflowEngineHost,
    type ActionRunner,
} from '@gobing-ai/ts-dual-workflow-engine';

const captureAction: ActionRunner & { seen: string[] } = {
    kind: 'capture',
    seen: [],
    async execute(options) {
        this.seen.push(String(options.message ?? ''));
        return { ok: true };
    },
};

const host = new WorkflowEngineHost()
    .registerAction(captureAction)
    .registerGuard({ kind: 'always', evaluate: async () => true });

const driver = new StateMachineDriver({
    host,
    persistence: new MemoryWorkflowPersistenceAdapter(),
});

const result = await driver.run(
    {
        name: 'approval',
        initialState: 'draft',
        terminalStates: ['done'],
        vars: { message: 'approved' },
        states: [
            { id: 'draft', onEnter: [{ kind: 'capture', options: { message: '${vars.message}' } }] },
            { id: 'done' },
        ],
        transitions: [{ from: 'draft', to: 'done', guard: { kind: 'always' } }],
    },
    { runId: 'approval-1' },
);

result.status; // "done"
result.finalState; // "done"
captureAction.seen; // ["approved"]
```

The driver persists each state snapshot, phase update, transition, and final run status through the configured persistence adapter.

### Error Resilience — `onError: 'continue'`

```ts
const host = new WorkflowEngineHost()
    .registerAction(failableAction)
    .registerGuard({ kind: 'always', evaluate: async () => true });

const driver = new StateMachineDriver({
    host,
    persistence: new MemoryWorkflowPersistenceAdapter(),
});

const result = await driver.run({
    name: 'resilient-approval',
    initialState: 'draft',
    terminalStates: ['done'],
    defaultOnError: 'continue', // workflow-level default
    states: [
        { id: 'draft', onEnter: [{ kind: 'audit', onError: 'fail' }] }, // overrides to fail-fast for audits
        { id: 'done' },
    ],
    transitions: [{ from: 'draft', to: 'done', guard: { kind: 'always' } }],
});
```

## Transition Flow Example

```ts
import {
    createDefaultWorkflowEngineHost,
    MemoryWorkflowPersistenceAdapter,
    WorkflowService,
} from '@gobing-ai/ts-dual-workflow-engine';

const service = new WorkflowService(
    createDefaultWorkflowEngineHost(),
    new MemoryWorkflowPersistenceAdapter(),
);

const result = await service.run({
    kind: 'transition-flow',
    name: 'linear-flow',
    initialNode: 'start',
    terminalNodes: ['done'],
    nodes: [
        { id: 'start', action: { kind: 'note', options: { message: 'started' } } },
        { id: 'done' },
    ],
    edges: [{ from: 'start', to: 'done' }],
});

result.status; // "done"
result.finalState; // "done"
```

The default host includes built-in `note`, `shell`, `event.emit`, `always`, `never`, and `action-ok` capabilities. For production systems, register domain-specific runners and keep shell execution explicit.

## Load Workflows from YAML

```ts
import { loadWorkflowDef, WorkflowService } from '@gobing-ai/ts-dual-workflow-engine';

const workflow = await loadWorkflowDef('./workflows/approval.yaml');
await service.run(workflow, { runId: 'approval-1' });
```

`loadWorkflowDef(path)` reads YAML or JSON from disk. File loads honor a top-level `$schema` ref by default, then validate the internal structural schema and semantic references before returning a `WorkflowDef`. The `$schema` value resolves from the bundled package schema — no network access; quote the value, since YAML treats a leading `@` as reserved. `loadWorkflowDefFromText(text, source)` handles inline definitions with internal validation only.

### State-machine YAML

`kind: state-machine` is optional because state-machine is the default shape, but including it makes the file easier to scan.

```yaml
# workflows/approval.yaml
$schema: "@gobing-ai/ts-dual-workflow-engine/schemas/state-machine-workflow.schema.json"
kind: state-machine
name: approval
initialState: draft
terminalStates: [done]
vars:
  reviewer: robin
env:
  allow: [APP_ENV]
states:
  - id: draft
    onEnter:
      - kind: note
        options:
          message: "review requested by ${vars.reviewer} in ${env.APP_ENV}"
  - id: approved
    onEnter:
      - kind: note
        options:
          message: approved
  - id: done
transitions:
  - from: draft
    to: approved
    guard:
      kind: always
  - from: approved
    to: done
```

```ts
import {
    createDefaultWorkflowEngineHost,
    loadWorkflowDef,
    MemoryWorkflowPersistenceAdapter,
    WorkflowService,
} from '@gobing-ai/ts-dual-workflow-engine';

const service = new WorkflowService(
    createDefaultWorkflowEngineHost(),
    new MemoryWorkflowPersistenceAdapter(),
);

const workflow = await loadWorkflowDef('./workflows/approval.yaml');
const result = await service.run(workflow, {
    runId: 'approval-1',
    env: { APP_ENV: 'development' },
});
```

### Transition-flow YAML

Transition-flow definitions must declare `kind: transition-flow`.

```yaml
# workflows/import-file.yaml
$schema: "@gobing-ai/ts-dual-workflow-engine/schemas/transition-flow-workflow.schema.json"
kind: transition-flow
name: import-file
initialNode: read
terminalNodes: [done]
vars:
  file: events.jsonl
nodes:
  - id: read
    type: action
    action:
      kind: note
      options:
        message: "reading ${vars.file}"
  - id: validate
    type: gate
  - id: done
edges:
  - from: read
    to: validate
  - from: validate
    to: done
    condition:
      kind: always
```

```ts
const workflow = await loadWorkflowDef('./workflows/import-file.yaml');
const result = await service.run(workflow, {
    runId: 'import-1',
    vars: { file: 'override.jsonl' },
});
```

`validateWorkflowDef()` is available when the caller already has an object and only needs validation.
Both `state-machine` and `transition-flow` root schemas also accept an optional `metadata` record
(`Record<string, unknown>`) for behavior-free host annotations (the engine never reads it; all other
unknown root keys still fail `.strict()`).

## Fresh-run Start State

A fresh run can begin at a declared state/node instead of the definition's `initialState` / `initialNode`
by marking that state `startable: true` and passing `startState`. This is **not** resume semantics: no
snapshot is loaded, `resumeMode` is never set, and the start state's on-enter/node action executes.

```yaml
states:
  - id: fetch          # normal entry
    onEnter:
      - kind: note
        options: { message: fetching }
  - id: publish        # opt in to being a start point
    startable: true
    onEnter:
      - kind: note
        options: { message: publishing }
```

```ts
await service.run(workflow, { startState: 'publish', vars: { publish_enabled: 'true' } });
```

`WorkflowService.run` refuses — before any run row is created, with `FSMError` — an undeclared state, a
terminal state, a failure state, a state not marked `startable`, and any `kind: 'dag'` workflow (DAG
resumes at node level instead). The marker is per-state by design: there is no workflow-level allow and no
caller override flag, because a mid-graph start on a state that assumed earlier artifacts must fail loud
rather than silently skip them. Resume semantics (`skip-enter` / `rerun-enter`, `resumeRerun`) are a
separate, unchanged path. See ADR-035.

## State Display Metadata

A state-machine state may declare presentation-only `display` metadata for plan/UI generators that read
the workflow definition. The engine accepts and preserves it but never reads it at run time — a
workflow with and without `display` runs identically.

```yaml
states:
  - id: fetch
    display:
      phase: fetch            # required: the phase group this state belongs to
      phaseTitle: Fetch       # optional: human title of the phase group
      title: Pull sources     # optional: human title of the state in plan/UI views
      show: plan              # optional: 'plan' (default) or 'on-entry'
    onEnter:
      - kind: note
        options: { message: fetching }
```

`display` is validated, not interpreted: `phase` is required and non-empty, the other keys are optional,
unknown sub-keys are rejected (the schema is strict), and `show` accepts only `'plan'` or `'on-entry'`.
Malformed metadata fails `loadWorkflowDef` / `loadWorkflowDefFromText` with a `WorkflowValidationError`
naming the state's `display` field. The default for absent `show` is `plan`, interpreted by consumers —
never by this engine. See ADR-036.

## Variables and Environment

Actions receive resolved template values. The engine supports:

| Template | Source |
|----------|--------|
| `${vars.name}` | Workflow vars merged with run vars |
| `${env.NAME}` | Environment values explicitly allowed by workflow config |
| `${runId}` | Current run ID |
| `${workflow}` | Workflow name |
| `${state}` / `${node}` | Current state or node ID |
| `${task}` | Workflow name (alias) |
| `${iteration}` | Current transition count |
| `${run}` | Run ID (alias) |
| `${runtime}` | Execution mode (`state-machine` or `transition-flow`) |

```ts
await service.run(workflow, {
    vars: { file: 'events.jsonl' },
    env: { API_TOKEN: process.env.API_TOKEN },
    metadata: { requestedBy: 'scheduler' },
});
```

The workflow definition controls which environment names are visible through `env.allow`.

## DB Persistence

```ts
import { createDbAdapter } from '@gobing-ai/ts-db';
import {
    applyWorkflowEngineSchema,
    createDefaultWorkflowEngineHost,
    DbWorkflowPersistenceAdapter,
    WorkflowService,
} from '@gobing-ai/ts-dual-workflow-engine';

const db = await createDbAdapter({ driver: 'bun-sqlite', url: './workflow.db' });
await applyWorkflowEngineSchema(db);

const service = new WorkflowService(
    createDefaultWorkflowEngineHost(),
    new DbWorkflowPersistenceAdapter(db),
);
```

Use `service.listRuns()` to read persisted run records. The adapter stores runs, phase snapshots, transition records, workflow state snapshots, and action runs across 5 tables. Schema is applied idempotently on every write path — late callers always find the tables. `DbWorkflowPersistenceAdapter` throws `RunCollisionError` on duplicate run ids. Corrupt payloads or DB errors during `processOnce()`/poll cycles on a queue consumer (when used with `@gobing-ai/ts-infra`'s `EventBus.createJobHandler()` bridge) are handled gracefully.

## Custom Actions and Guards

Register domain-specific runners directly on the host:

```ts
import { WorkflowEngineHost } from '@gobing-ai/ts-dual-workflow-engine';

const host = new WorkflowEngineHost();

// Custom action
host.registerAction({
  kind: 'send-email',
  async execute(options, context) {
    await mailer.send(String(options.to), String(options.subject));
    return { ok: true };
  },
});

// Custom guard
host.registerGuard({
  kind: 'isBusinessHours',
  async evaluate() {
    const hour = new Date().getHours();
    return hour >= 9 && hour < 17;
  },
});
```

Registered actions and guards are available to any workflow definition by their `kind` string. Internally, the host uses `CapabilityRegistry` from `@gobing-ai/ts-runtime/extension` to track registrations with origin metadata (`'builtin'`, `'extension'`, or `'core'`). Query origin with `host.actionOrigin(kind)` / `host.guardOrigin(kind)`.

## Extension Loading

For modules that bundle multiple actions and/or guards together, use the trust-gated extension loader. Each extension module must export an object with a string `name` and an `actions[]` and/or `guards[]` array:

```ts
// my-extension.ts — extension module (compiled separately or in-project)
export default {
  name: 'my-workflow-extensions',
  actions: [
    {
      kind: 'audit-log',
      async execute(options) {
        console.log('AUDIT', options.event);
        return { ok: true };
      },
    },
  ],
  guards: [
    {
      kind: 'feature-flag',
      async evaluate(options) {
        return featureFlags.isEnabled(String(options.flag));
      },
    },
  ],
};
```

```ts
import {
  loadWorkflowExtensionsIntoHost,
  WorkflowEngineHost,
} from '@gobing-ai/ts-dual-workflow-engine';

const host = new WorkflowEngineHost();

await loadWorkflowExtensionsIntoHost(
  host,
  [{ kind: 'actions', path: './exts/audit.ts', baseDir: '/project/workflows', sourceName: 'my-config' }],
  {
    allowExtensions: true,        // required — disabled by default
    moduleLoader: (absPath) => import(absPath),
  },
);
```

When a ref has `kind: 'actions'`, only the module's `actions[]` entries are registered; `guards[]` in the same module are ignored (and vice versa). Override warnings are emitted through an optional `logger.warn` callback when an extension replaces a built-in capability.

### Declaring extensions in YAML

Like rule presets, a workflow file can declare relative extension modules inline. Both dialects accept an optional top-level `extensions` block with `actions` and/or `guards` arrays; the paths are resolved against the declaring YAML's directory and must be relative (absolute paths and `..` traversal are rejected at parse time):

```yaml
# workflows/approval.yaml
kind: state-machine
name: approval
extensions:
  actions: ["./exts/audit.ts"]
  guards: ["./exts/flag.ts"]
initialState: draft
terminalStates: [done]
states:
  - id: draft
  - id: done
transitions:
  - from: draft
    to: done
    guard:
      kind: feature-flag
```

```ts
import {
  collectWorkflowExtensions,
  loadWorkflowDefFromText,
  loadWorkflowExtensionsIntoHost,
  WorkflowEngineHost,
} from '@gobing-ai/ts-dual-workflow-engine';
import { dirnamePath } from '@gobing-ai/ts-runtime';

const def = loadWorkflowDefFromText(yamlText);
const refs = collectWorkflowExtensions(def.name, dirnamePath(workflowPath), def.extensions);
await loadWorkflowExtensionsIntoHost(host, refs, {
  allowExtensions: true,
  moduleLoader: (absPath) => import(absPath),
});
```

`collectWorkflowExtensions` maps the block to `WorkflowExtensionRef[]` (kind order `actions` then `guards`) without importing or resolving anything; it is the workflow analog of rule-engine's `collectExtensions`.

### Security

**Extension modules execute arbitrary code.** The trust gate is fail-closed:

- `allowExtensions` defaults to `false`. When refs are present and loading is not explicitly allowed, the loader throws **before any import** — a declared extension is never silently dropped.
- Extension paths are rejected at schema parse time (absolute paths and `..` traversal) and again at load time by `assertRelativeExtensionPath`.
- The caller controls the `moduleLoader` function. Tests use a stub; production callers use `(absPath) => import(absPath)`. The loader itself has no ambient code-loading capability.

## Zod Schemas

```ts
import { StateMachineWorkflowDefSchema, WorkflowDefSchema } from '@gobing-ai/ts-dual-workflow-engine';

// Parse and validate an unknown object as a state-machine workflow
const workflow = StateMachineWorkflowDefSchema.parse(rawObject);

// Parse and validate as either workflow kind
const def = WorkflowDefSchema.parse(rawObject);
```

`WorkflowDefSchema` is a `z.union` of `StateMachineWorkflowDefSchema`, `TransitionFlowWorkflowDefSchema`, and `DagWorkflowDefSchema` (`kind: 'dag'`). `ActionDefSchema` and `GuardDefSchema` validate individual action/guard definitions.

## Variable Utilities

Low-level template resolution is available for callers that build workflow-adjacent tooling:

```ts
import { mergeVars, resolveTemplates, resolveTemplateString, runtimeBuiltins } from '@gobing-ai/ts-dual-workflow-engine';

// Merge workflow-level vars with per-run overrides
const vars = mergeVars({ file: 'default.jsonl' }, { file: 'override.jsonl' });
// { file: 'override.jsonl' }

// Resolve templates in an options object
const resolved = resolveTemplates(
  { message: 'Hello ${vars.name}', count: '${iteration}' },
  { vars: { name: 'Robin' }, env: {}, builtins: { iteration: 3 } },
);
// { message: 'Hello Robin', count: '3' }

// Single-string resolution
resolveTemplateString('Run ${runId} in ${runtime}', {
  vars: {}, env: {},
  builtins: { runId: 'abc', runtime: 'state-machine' },
});
// "Run abc in state-machine"
```

## Observability

The workflow engine uses a **three-layer observability model**:

| Layer | Tool | Consumer |
|-------|------|----------|
| Logs | `getLogger('workflow')` (run-scoped via `child()`) | Human-readable debugging / file output |
| Traces | `traceAsync('workflow.run')` + `addSpanEvent` per step | Distributed perf correlation (OTel) |
| Events | `EventBus<WorkflowEngineEvents>` | Programmatic in-process subscription (progress bars, CI dashboards) |

All three layers are **additive** — EventBus does not replace logging or tracing. A consumer who wants a progress bar subscribes to events; a consumer who wants traces attaches an OTel collector; both work independently.

Action runners also receive the persisted action-row identity as
`ActionRunContext.actionId`. It is optional for source compatibility with hosts
that invoke a runner directly, but engine-driven execution always supplies it
after `saveActionStart` succeeds. Consumers can use it to correlate runner-owned
output or control events without widening the persisted action schema.

### Event Map

`WorkflowEngineEvents` is a typed event map. All events are prefixed `workflow.`:

| Event | Payload | When |
|-------|---------|------|
| `workflow.run.started` | `{ workflowName, mode, runId, dryRun, externalKey? }` | When a run begins (inside the span) |
| `workflow.run.done` | `{ runId, finalState, transitionsTaken, externalKey? }` | When a run completes successfully |
| `workflow.run.failed` | `{ runId, finalState, reason, externalKey? }` | When a run fails |
| `workflow.node.enter` | `{ runId, node, transitionsTaken }` | When entering a state or node |
| `workflow.node.transition` | `{ runId, from, to, trigger, externalKey? }` | On a state/node transition |
| `workflow.action.start` | `{ runId, node, kind }` | When an action starts executing |
| `workflow.action.done` | `{ runId, node, kind, durationMs, ok }` | When an action finishes (success or failure) |
| `workflow.action.failed_continue` | `{ runId, node, transitionsTaken, error? }` | When a non-fatal action failure is continued past |
| `workflow.custom` | `{ name, payload }` | Emitted by the builtin `event.emit` action |
| `workflow.hitl.note` | `{ runId, node, message }` | Emitted by the builtin `note` action |
| `workflow.guard.evaluated` | `{ runId, from, to, kind, passed, externalKey? }` | When a guard condition is evaluated (fires for every guard) |
| `workflow.hitl.ask` | `{ runId, node, kind, message }` | When an interactive HITL prompt is presented |
| `workflow.hitl.response` | `{ runId, node, ok }` | When a HITL prompt receives a response |
| `workflow.run.reseeded` | `{ runId, fromState, toState, externalKey? }` | When a run's state is force-set via reseed |
| `workflow.transition.requested` | `{ runId, from, to, trigger, externalKey? }` | When an external transition request is allowed and committed |
| `workflow.transition.denied` | `{ runId, from, to, reason, externalKey? }` | When an external transition request is denied |
| `workflow.run.paused` | `{ runId, node, transitionsTaken, externalKey? }` | When a run pauses at a declared pause point |
| `workflow.run.resumed` | `{ runId, node, resumeMode, ownerAttemptId, externalKey? }` | When a paused or interrupted run is resumed (`resumeMode`: `skip-enter` \| `rerun-enter`) |
| `workflow.run.interrupted` | `{ runId, node?, reason, externalKey?, severity }` | When a running run is marked interrupted (crash marker / external stop) |
| `workflow.branch.started` | `{ runId, parallelNode, branchId, node }` | When an execution branch in a parallel region starts |
| `workflow.branch.done` | `{ runId, parallelNode, branchId, durationMs, ok }` | When an execution branch in a parallel region finishes |
| `workflow.branch.failed` | `{ runId, parallelNode, branchId, error? }` | When an execution branch in a parallel region fails |
| `workflow.branch.paused` | `{ runId, parallelNode, branchId, node }` | When an execution branch in a parallel region pauses |
### Compatibility Policy

The event map is a **cross-package public contract**. Policy: **additive-only** — new events allowed, new optional payload fields allowed; never rename, remove, or repurpose an existing event or field.

### Subscriber Contract

Event handlers registered via `EventBus.on()` or `EventBus.once()` **must** be:
- **Fast** — handlers run synchronously on the emit call path; slow handlers stall the workflow execution
- **Non-throwing** — handler errors are swallowed by `EventBus`; durable behavior must never depend on event delivery
- **Best-effort** — the engine emits via `void emit()` (fire-and-forget); async handlers are not awaited

For **durable** audit/history/telemetry, use the persistence layer — every record is written incrementally during the run via direct adapter calls, not through the event bus.

### Delivery Scope

Event subscriptions are **process-local**: subscribe at startup, receive every event the run produces within
that process. When a run spans multiple processes (e.g. created in process A, re-attached in process B via
E1 durable runs, or resumed after restart via E3), each process receives only the events emitted during
its own execution window. **Cross-process event delivery is explicitly out of scope** — consumers who need
run-agnostic event history should build on the persistence layer instead.

This design keeps the EventBus zero-config and test-friendly: no message broker, no serialization, no
delivery guarantees. A subscriber in one process never receives events from another process's run
execution.

### Interruption & resume ownership (ADR-025)

Durable runs survive crashes. A crashed owner leaves its run in `running`; an operator (or watchdog) marks
it via `service.interruptRun(runId, reason)` — a CAS that only interrupts genuinely running runs — flipping
status to `interrupted` with a persisted `interrupt_reason`.

Resuming an interrupted run re-executes actions by default (`rerun-enter`), but only into states/nodes
marked `resumeRerun: true`; anything else is refused loudly with `FSMError` before any mutation. Paused runs
resume with `skip-enter` by default (pause-point actions treated as complete, execution advances past the
pause). Both modes accept an explicit `resumeMode` override.

A successful action may return `{ ok: true, pause: true }` to suspend immediately after that action.
State-machine snapshots retain the next action index and, for exit actions, the selected transition.
The default resume runs only the unexecuted suffix, preserving earlier side effects and variables.
Transition-flow and DAG nodes acknowledge the completed action before continuing to dependent nodes.
An action failure takes precedence over a pause request.

Concurrent resumes are settled by the adapter's `claimRunOwnership` CAS: exactly one attempt flips the run
to `running` and records its `owner_attempt`/`owner_pid`; losers receive `WorkflowResumeError` naming the
winner. Never retry a lost claim blindly — interrupt the stale owner first.

### Usage

Pass an `EventBus` via `WorkflowRunOptions.events`:

```ts
import { EventBus } from '@gobing-ai/ts-infra';
import type { WorkflowEngineEvents } from '@gobing-ai/ts-dual-workflow-engine';

const events = new EventBus<WorkflowEngineEvents>();
events.on('workflow.action.done', ({ runId, kind, durationMs, ok }) => {
    console.log(`Action ${kind} in run ${runId}: ${durationMs}ms, ok=${ok}`);
});

await service.run(workflow, { runId: 'r1', events });
```

When no `events` option is provided, the engine incurs zero observability overhead — no emit calls, no handler invocations. The event bus is purely opt-in.

## RunLifecycle

`RunLifecycle` is the shared bookkeeping layer all three drivers delegate to. It manages:

- **Run identity** — generates a `runId` (or honors caller-provided), timestamps, and run record
- **Persistence sequencing** — `createRun` → per-step atomic `commitHop` (transition + state + phase in one batch) → `finalizeRun` at the end (ADR-020)
- **Observability** — wraps the full run in an OTel span, emits span events, logs each lifecycle event through `@gobing-ai/ts-infra` logger, and optionally emits `WorkflowEngineEvents` via an injected `EventBus`
- **Error resilience** — `warnActionFailed()` logs non-fatal warnings for `onError: 'continue'` actions

```ts
import { RunLifecycle, type RunLifecycleDeps } from '@gobing-ai/ts-dual-workflow-engine';

// Direct usage (typically only for custom driver implementations)
const result = await RunLifecycle.run(
  'my-workflow',
  'state-machine',
  { persistence: adapter },
  { runId: 'custom-1' },
  async (lifecycle) => {
    await lifecycle.enter('step-1', 0);
    // ... execute actions ...
    return await lifecycle.done('step-1', 1);
  },
);
```

For multi-step runs, use `commitHop` instead of separate `recordTransition` + `saveWorkflowState` calls:

```ts
// commitHop atomically commits transition, state, and optional phase (ADR-020)
await lifecycle.commitHop(fromState, toState, trigger, transitionsTaken);
```

On the next iteration, call `enter()` with `persist: false` to skip persistence (the state was already
persisted atomically by commitHop):

```ts
await lifecycle.enter(targetState, transitionsTaken, false);
```

## Error Handling

| Error Class | When |
|-------------|------|
| `WorkflowValidationError` | Definition validation fails (schema, semantics, template references) |
| `FSMError` | Runtime state-machine driver error (missing state/node, invalid target) |
| `RunCollisionError` | Duplicate `runId` when creating a new run |

Action failures, including thrown action exceptions, follow `onError` and normally return a
`WorkflowRunResult` with `status: 'failed'`. Unexpected guard or persistence exceptions finalize
the run as failed and reject the call; see the recovery contract below.

### Error Policy (`onError`)

Actions, workflow definitions, and `WorkflowRunOptions` accept `onError?: 'fail' | 'continue'`.
The resolved policy follows precedence `action.onError ?? workflow.defaultOnError ?? runOptions.onError ?? 'fail'`.

- **`'fail'`** (default): the run halts immediately with `status: 'failed'`.
- **`'continue'`**: logs a structured warning through `RunLifecycle.warnActionFailed()` and advances to the next
  state, node, guard, or edge evaluation. A node with no outbound edges that fails with `'continue'` still
  terminates as `done`.

## Boundary Notes

### Recovery and persistence contract

- Action exceptions become failed results and follow `onError`. Action audit finalization is
  awaited before subsequent actions or guards; a persistence rejection is not swallowed.
  Unexpected execution failures finalize the run as failed and rethrow. If that finalization
  also fails, an `AggregateError` preserves both errors.
- Paused snapshots restore effective variables, the run-wide transition counter, and the last
  action's `ok` bit for `action-ok`. Additional guard evidence belongs in saved variables or an
  application-owned record; raw action payloads are not copied around the redactor.
- External transitions use workflow defaults, then saved variables, then caller overrides, and
  preserve the resulting variables and counter in the next snapshot.
- Calling `run` with an existing `externalKey` attaches and returns the recorded position/status;
  it does not execute that run again. Use `resumeRun` for paused/interrupted continuation. An
  attachment before the creator's first snapshot may return `running` with an empty `finalState`.
  Original failure reasons are not recoverable from existing run records.
- Persistence adapters must preserve `owner_attempt` on create/attach: it identifies the creator
  or latest resume attempt and prevents duplicate execution when callers race on an external key.
  DB and memory adapters implement this contract. Wrappers that swallow persistence failures
  retain their own weaker durability guarantee.

- The engine executes workflows; it does not provide a scheduler. Use `@gobing-ai/ts-infra` scheduler or an external cron trigger to start runs.
- Persistence is adapter-based. Downstream apps own DB lifecycle and migration ordering.
- Action and guard runners are the extension points. Keep domain behavior there, not in workflow parsing.
- The host's `CapabilityRegistry` tracks the origin (`'builtin'`, `'extension'`, `'core'`) of every registered action and guard — query it with `host.actionOrigin(kind)` / `host.guardOrigin(kind)`.
- HITL types (`HitlRequest`, `HitlAnswer`, `HitlResponder`) are interfaces only — this package ships no HITL implementation.
