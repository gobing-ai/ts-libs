---
schema_version: 1
name: Add startKevServer with readiness wait and contained dispose
status: todo
template: feature-impl
created_at: 2026-12-02T21:01:32.184Z
updated_at: "2026-12-02T21:42:02.646Z"
feature_id: O5
priority: P2
tags:
  - ai-decision
  - kev
  - process

estimate_hours: 6
---

## 0128. Add startKevServer with readiness wait and contained dispose

### Background

Add the opt-in, library-owned Kev server lifecycle (ADR-046). `startKevServer` does the following:
- spawns `uv run --extra serve python -m kev.serve` in a checkout the caller supplies, through ts-runtime `ProcessExecutor.runStreaming`;
- waits until `GET /v1/models` returns 200;
- returns a handle whose `dispose` stops the server.

Implements: R1 (startKevServer spawns kev.serve through ProcessExecutor and resolves once /v1/models answers); R2 (early exit or readiness timeout fails with DecisionConnectionError and leaves no child running); R3 (dispose stops the server with SIGTERM then SIGKILL, idempotently, without orphaning the python child); R4 (server output is drained into a bounded buffer so a chatty server never blocks); R5 (misconfiguration is rejected before any spawn); R6 (an already-running server at baseURL is reused instead of spawned).

Depends on: O4 task 0126, which creates `packages/ai-decision/src/providers/` and `createKevProvider` and adds the `DecisionConnectionError` → `no-backend` hub branch. Today `hub.ts:592-596` maps only `DecisionConfigError` to `no-backend`.

Design: docs/design/kev-server-lifecycle.md (ADR-046).

Rubric: E3 D1 L2 C2 R2 = 10 → decompose (process lifecycle seam, orphan risk).

**Refine corrections (2026-12-02)**
1. **Containment premise resolved by experiment.** Setup: uv 0.11.28 on macOS, with a python child that spawns a `sleep` grandchild.
   - SIGTERM to the `uv` pid reaches python, and python's handler reaps the grandchild. All three processes are gone after 500 ms.
   - SIGKILL to the `uv` pid leaves python and the grandchild running.

   So SIGTERM is the containment path and SIGKILL escalation is a known ceiling. The satellite's three-rung "ladder" is replaced by this decision; see Design and R8.
2. **Why not `ProcessExecutor.run`.** It does own process-group containment: `signal` plus `timeout: null` give a detached group with SIGTERM→SIGKILL escalation (`packages/runtime/src/process-executor.ts:304-325`, `:808-816`). But it keeps all stdout/stderr in memory until exit. execa's `maxBuffer` defaults to 100 MB (`execa@9.6.1 lib/arguments/specific.js:100`), and on overflow it aborts the stream (`lib/io/max-buffer.js`). That is unbounded memory, then a kill, for a long-lived server. It is rejected; `runStreaming` stays (`:436-480`, plain `Bun.spawn`, no group).
3. **The run guard now uses the upstream flag.** Old plan: a home-made hub-id/`head.pt` check. Upstream defines `is_hub_id(run) = not isdir(run) and HUB_ID.fullmatch(run)` (kev/checkpoint.py:34-35 @0a7b8d15), and `main()` falls back only to `--fallback` (kev/serve.py:333-340). Passing `--fallback <run>` therefore removes the silent `runs/smoke` swap, and a bad run surfaces as an early exit with the output tail. R5 drops the `run` validation.
4. **`uvPath` option added (default `'uv'`).** launchd and systemd PATHs often lack `~/.local/bin`, and the E2E stub needs it.
5. **The real-uv E2E is gated.** CI has no `uv` (no `.github/workflows` file mentions it), so the containment E2E runs only when `uv` is on PATH and logs a skip reason otherwise. The CI-safe E2E uses a stub executable for drain, readiness, early exit and timeout.

### Requirements

- [ ] R1. `packages/ai-decision/src/providers/kev-server.ts` exports `startKevServer(options: KevServerOptions): Promise<KevServerHandle>`, `KevServerOptions` and `KevServerHandle`, per docs/design/kev-server-lifecycle.md § Surface. Defaults: run `jaredpalmer/kev-0.8b`, host `127.0.0.1`, port 8008, uvPath `'uv'`, readyTimeoutMs 600000, pollIntervalMs 500, killGraceMs 5000, outputLines 200.
- [ ] R2. Spawn only via `executor.runStreaming({ command: uvPath, args: ['run','--extra','serve','python','-m','kev.serve','--run',run,'--fallback',run,'--host',host,'--port',String(port)], cwd: kevDir, env, label: 'kev.serve' })`.
  - The default executor is `new NodeProcessExecutor()`.
  - `env` merges the caller's `env` with `KEV_API_KEY` when `apiKey` is set and is not `'local'`.
  - No `node:child_process`, `Bun.spawn` or `process.env` use in ai-decision.
- [ ] R3. Ready means `GET http://{host}:{port}/v1/models` returns 200.
  - Fetch rejections and non-200 responses while polling are retried every pollIntervalMs.
  - If `exited` resolves first → `DecisionConnectionError("kev.serve exited (<code>) before ready: <last ≤20 lines>")`.
  - If the deadline passes first → `await dispose()`, then `DecisionConnectionError("kev.serve not ready after <ms> ms: <tail>")`.
- [ ] R4. stdout and stderr readers start right after spawn and are drained to EOF. Decoded lines go into one ring buffer capped at outputLines (oldest dropped). `handle.output()` returns a copy. Drain errors are swallowed; they must never reject `startKevServer` or `dispose`.
- [ ] R5. Before any probe or spawn, a `kevDir` that is missing or has no `pyproject.toml` → `DecisionConfigError('kevDir', …)`. The check uses `fileSystem.exists`; the default is `createNodeFileSystem()`, injectable as `fileSystem`.
- [ ] R6. Probe once before spawning. On a 200, return `{ baseURL, pid: null, reused: true, exited: <never-settling promise>, output: () => [] }`; `dispose` is a no-op and the executor is never called.
- [ ] R7. `dispose()` does nothing more if the process has already exited. Otherwise it sends `kill('SIGTERM')`, races `exited` against killGraceMs, then sends `kill('SIGKILL')` and awaits `exited`. The promise is memoised, so concurrent and repeated calls share it. It never throws on an already-exited child.
- [ ] R8. Containment:
  - SIGTERM through `uv` leaves no surviving process in the spawned tree. This is proven by the gated real-uv E2E: a fake `kev/serve.py` spawns a grandchild and handles SIGTERM.
  - SIGKILL escalation reaches only the `uv` pid and may orphan python. Document this as the known ceiling in a `ponytail:` comment and in the satellite.
  - A process-group option on `runStreaming` is the upgrade. It is a ts-runtime shared-infra change and is out of scope; do not implement it without operator approval.
- [ ] R9. Export `startKevServer`, `KevServerOptions` and `KevServerHandle` from the ai-decision main barrel.

### Acceptance Criteria

- [ ] AC1 — startKevServer spawns kev.serve through ProcessExecutor and resolves once /v1/models answers
- [ ] AC2 — Early exit or readiness timeout fails with DecisionConnectionError and leaves no child running
- [ ] AC3 — dispose stops the server with SIGTERM then SIGKILL, idempotently, without orphaning the python child
- [ ] AC4 — Server output is drained into a bounded buffer so a chatty server never blocks
- [ ] AC5 — Misconfiguration is rejected before any spawn
- [ ] AC6 — An already-running server at baseURL is reused instead of spawned

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen: a Kev-specific helper next to `createKevProvider`, over the `runStreaming` handle (`pid`, `stdout`, `stderr`, `exited`, `kill`; `packages/runtime/src/process-executor.ts:242-250`), so no new runtime seam is needed. SIGTERM through `uv` is the containment path, verified on uv 0.11.28 (Refine corrections #1).

Readiness uses `GET /v1/models`, because upstream calls `uvicorn.run` only after `ck.load` returns (kev/serve.py:342-356 @0a7b8d15). Passing `--fallback <run>` disables upstream's silent fallback (kev/serve.py:333-340).

Rejected:
- `ProcessExecutor.run` with `signal` + `timeout: null`. It has group kill, but its buffered result grows in memory up to execa `maxBuffer` (100 MB) and then aborts the stream (Refine corrections #2).
- A `runStreaming` process-group option. It is the right long-term fix for the SIGKILL ceiling, but it is a shared ts-runtime change and needs operator approval.
- Spawning `<kevDir>/.venv/bin/python` directly. It needs a prior `uv sync`, loses uv's auto-sync, and doubles the spawn paths.
- Re-implementing upstream `is_hub_id` (it duplicates logic `--fallback` already makes safe).
- A generic ServerSupervisor (one consumer).
- Parsing the "serving …" stdout line (not a contract).
- Restart or supervision.

Invariants:
- fetch, spawn and filesystem all go through injected ports (`fetch`, `executor`, `fileSystem`);
- the timeout path always disposes before it rejects;
- `dispose` is memoised and never throws;
- output memory is bounded by outputLines.

Anti-patterns:
- reading the pipes lazily, because a full 64 KB pipe stalls uvicorn;
- an unbounded output array;
- arming a second timer per poll instead of one deadline;
- `process.env` (use the `env` option).

Test seams:
- unit tests use a fake `ProcessExecutor` whose `runStreaming` returns a controllable `PipeProcess` (ReadableStreams plus a deferred `exited`);
- the CI E2E uses a stub `uvPath` script (`tests/fixtures/fake-kev/uv`, a bun script that ignores the uv argv and serves `/v1/models` after floods of stdout);
- the gated E2E uses real `uv` with `tests/fixtures/fake-kev/{pyproject.toml,kev/serve.py}`.

### Plan

1. Write `packages/ai-decision/tests/kev-server.test.ts` first, against the fake executor, fetch and fileSystem. Cover:
   - exact argv including `--fallback`;
   - cwd, and env with and without `KEV_API_KEY`;
   - readiness only after a 200, with rejected and 503 polls retried;
   - early exit → `DecisionConnectionError` with the tail;
   - deadline → SIGTERM sent before the reject;
   - a missing kevDir or `pyproject.toml` → `DecisionConfigError` and zero `runStreaming` calls;
   - a reused server → zero spawns and a no-op dispose;
   - dispose ordering (SIGTERM, then SIGKILL after the grace period), idempotency and concurrency;
   - an output ring capped at outputLines.
2. Implement `providers/kev-server.ts` and add the barrel exports.
3. Add the fixture `tests/fixtures/fake-kev/`:
   - `uv`: an executable bun script that writes about 1 MB to stdout, then serves `/v1/models` on the `--port` arg, and exits on SIGTERM;
   - `pyproject.toml`;
   - `kev/serve.py`: binds `/v1/models` with `http.server`, spawns `sleep 300`, and reaps it on SIGTERM.

   `tests/kev-server.e2e.test.ts` then runs two cases with a real `NodeProcessExecutor`:
   - CI-safe, with `uvPath` set to the stub: readiness, `output().length` ≤ outputLines, and the pid gone after dispose;
   - gated on `uv` being available (probe with `new NodeProcessExecutor().run({ command: 'uv', args: ['--version'] })` and treat a failure as unavailable; ts-runtime has no `which` helper, and `Bun.which` is banned): real uv plus the fake `serve.py`, with no python or grandchild pid alive after dispose. It logs "skip: uv not on PATH" otherwise; no `.skip`.
4. Add an opt-in live test gated on the `KEV_LIVE_DIR` env read via `getProcessEnv`: start the real server, run one `/v1/models` request, dispose. It logs its skip reason.
5. Run `bun run spur-check` and `bun run build`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
