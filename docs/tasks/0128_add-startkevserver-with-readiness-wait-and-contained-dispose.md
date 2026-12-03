---
schema_version: 1
name: Add startKevServer with readiness wait and contained dispose
status: done
template: feature-impl
created_at: 2026-12-02T21:01:32.184Z
updated_at: "2026-12-03T03:04:39.598Z"
feature_id: O5
priority: P2
tags:
  - ai-decision
  - kev
  - process

estimate_hours: 6
done_forced: "false"
done_reason: unforced close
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

- [x] R1. `packages/ai-decision/src/providers/kev-server.ts` exports `startKevServer(options: KevServerOptions): Promise<KevServerHandle>`, `KevServerOptions` and `KevServerHandle`, per docs/design/kev-server-lifecycle.md § Surface. Defaults: run `jaredpalmer/kev-0.8b`, host `127.0.0.1`, port 8008, uvPath `'uv'`, readyTimeoutMs 600000, pollIntervalMs 500, killGraceMs 5000, outputLines 200.
- [x] R2. Spawn only via `executor.runStreaming({ command: uvPath, args: ['run','--extra','serve','python','-m','kev.serve','--run',run,'--fallback',run,'--host',host,'--port',String(port)], cwd: kevDir, env, label: 'kev.serve' })`.
  - The default executor is `new NodeProcessExecutor()`.
  - `env` merges the caller's `env` with `KEV_API_KEY` when `apiKey` is set and is not `'local'`.
  - No `node:child_process`, `Bun.spawn` or `process.env` use in ai-decision.
- [x] R3. Ready means `GET http://{host}:{port}/v1/models` returns 200.
  - Fetch rejections and non-200 responses while polling are retried every pollIntervalMs.
  - If `exited` resolves first → `DecisionConnectionError("kev.serve exited (<code>) before ready: <last ≤20 lines>")`.
  - If the deadline passes first → `await dispose()`, then `DecisionConnectionError("kev.serve not ready after <ms> ms: <tail>")`.
- [x] R4. stdout and stderr readers start right after spawn and are drained to EOF. Decoded lines go into one ring buffer capped at outputLines (oldest dropped). `handle.output()` returns a copy. Drain errors are swallowed; they must never reject `startKevServer` or `dispose`.
- [x] R5. Before any probe or spawn, a `kevDir` that is missing or has no `pyproject.toml` → `DecisionConfigError('kevDir', …)`. The check uses `fileSystem.exists`; the default is `createNodeFileSystem()`, injectable as `fileSystem`.
- [x] R6. Probe once before spawning. On a 200, return `{ baseURL, pid: null, reused: true, exited: <never-settling promise>, output: () => [] }`; `dispose` is a no-op and the executor is never called.
- [x] R7. `dispose()` does nothing more if the process has already exited. Otherwise it sends `kill('SIGTERM')`, races `exited` against killGraceMs, then sends `kill('SIGKILL')` and awaits `exited`. The promise is memoised, so concurrent and repeated calls share it. It never throws on an already-exited child.
- [x] R8. Containment:
  - SIGTERM through `uv` leaves no surviving process in the spawned tree. This is proven by the gated real-uv E2E: a fake `kev/serve.py` spawns a grandchild and handles SIGTERM.
  - SIGKILL escalation reaches only the `uv` pid and may orphan python. Document this as the known ceiling in a `ponytail:` comment and in the satellite.
  - A process-group option on `runStreaming` is the upgrade. It is a ts-runtime shared-infra change and is out of scope; do not implement it without operator approval.
- [x] R9. Export `startKevServer`, `KevServerOptions` and `KevServerHandle` from the ai-decision main barrel.

### Acceptance Criteria

- [x] AC1 — startKevServer spawns kev.serve through ProcessExecutor and resolves once /v1/models answers
- [x] AC2 — Early exit or readiness timeout fails with DecisionConnectionError and leaves no child running
- [x] AC3 — dispose stops the server with SIGTERM then SIGKILL, idempotently, without orphaning the python child
- [x] AC4 — Server output is drained into a bounded buffer so a chatty server never blocks
- [x] AC5 — Misconfiguration is rejected before any spawn
- [x] AC6 — An already-running server at baseURL is reused instead of spawned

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

The opt-in Kev server lifecycle is one module next to `createKevProvider`, built on the
`runStreaming` handle (ADR-046), with every effect behind an injected port.

| Area | Change |
| --- | --- |
| `packages/ai-decision/src/providers/kev-server.ts` | New. `startKevServer(options)` / `KevServerOptions` / `KevServerHandle`; defaults `run = jaredpalmer/kev-0.8b`, `host = 127.0.0.1`, `port = 8008`, `uvPath = 'uv'`, `readyTimeoutMs = 600_000`, `pollIntervalMs = 500`, `killGraceMs = 5_000`, `outputLines = 200`. |
| `…kev-server.ts:118-150` | R2 — the only spawn is `executor.runStreaming({ command: uvPath, args: ['run','--extra','serve','python','-m','kev.serve','--run',run,'--fallback',run,'--host',host,'--port',port], cwd: kevDir, env, label: 'kev.serve' })`; the executor default is `new NodeProcessExecutor()`; `KEV_API_KEY` is added only for a real key; no `node:child_process`/`Bun.spawn`/`process.env` in the package. |
| `…kev-server.ts:96-112, 232-258` | R3 — `GET /v1/models` 200 is readiness; rejected and non-200 polls retry every `pollIntervalMs`; an early exit rejects with `DecisionConnectionError("kev.serve exited (<code>) before ready: <tail>")`; the deadline disposes first, then rejects with `"kev.serve not ready after <ms> ms: <tail>"`. One deadline, not a timer per poll. |
| `…kev-server.ts:152-190` | R4 — both streams drain immediately into one line ring capped at `outputLines` (oldest dropped); `output()` returns a copy; drain errors are swallowed. |
| `…kev-server.ts:105-108` | R5 — `kevDir` must exist and hold `pyproject.toml`, checked through `fileSystem.exists` before any probe or spawn. |
| `…kev-server.ts:114-124` | R6 — one probe precedes the spawn; a 200 returns `{ reused: true, pid: null, exited: <never settles>, output: () => [], dispose: no-op }`. |
| `…kev-server.ts:195-230` | R7 — `dispose` returns early once exited, otherwise SIGTERM → race `exited` against `killGraceMs` → SIGKILL → await `exited`; memoised, never throws, never clobbers the exit code. |
| `…kev-server.ts:207-212` | R8 — the `ponytail:` comment records the ceiling: SIGKILL reaches only the `uv` pid, so a python grandchild can outlive a stuck SIGTERM; the upgrade is a process-group option on `runStreaming` (ts-runtime, out of scope). The satellite already documents it (`docs/design/kev-server-lifecycle.md:68-72`). |
| `packages/ai-decision/src/index.ts` | Barrel exports the module (`startKevServer`, `KevServerOptions`, `KevServerHandle`). |
| `packages/ai-decision/tests/providers/kev-server.test.ts` | Ten unit cases over fake executor/fileSystem/fetch: exact argv incl. `--fallback`, cwd/env with and without `KEV_API_KEY`, `uvPath`/host/port/run overrides, readiness after a rejected and a 503 poll, early exit with the tail, deadline disposing before rejecting, missing checkout with zero spawns, reuse with a no-op dispose, SIGTERM→SIGKILL escalation and memoisation, exited-child no-op, and the bounded output copy. |
| `packages/ai-decision/tests/kev-server.e2e.test.ts` + `tests/fixtures/fake-kev/` | Repeatable artifact `.spur/run/0128-kev-server-e2e.json`. Stub-`uv` case through a real `NodeProcessExecutor` (readiness, ~1 MB flood drained to a 20-line ring, pid gone after dispose); a `pyproject.toml`-less checkout rejected; a `uv`-gated containment case (real `uv`, the fake `kev/serve.py` spawning a grandchild) asserting both pids are gone after dispose — **executed on this host** (`real-uv` row present); an opt-in live probe gated on `KEV_LIVE_DIR` that logs its skip reason. Ports derive from the process pid so a parallel suite run cannot collide. |

**Test isolation (found while gating).** `packages/ai-runner/tests/model-health-probe.test.ts`
replaces `globalThis.fetch` for the whole bun process and leaves it replaced, so any later file that
reads the global `fetch` probes with that mock. The E2E therefore builds its probe on `node:http`
instead of a mocked global; the leaked global itself is pre-existing and out of scope here (recorded
in the review findings).

**Gate.** `bun run spur-check` clean (554 files, 14 workspace typechecks, 3,239 tests, both rule
presets, 60/60 rule-fixture pairs) and `bun run build` green for all 10 packages. The E2E artifact
`.spur/run/0128-kev-server-e2e.json` records both executed rows (`stub-uv`, `real-uv`) with
`pidAliveAfterDispose: false` and `grandchildAliveAfterDispose: false`.

Verification fix pass: a hung HTTP probe previously bypassed the readiness deadline and child-exit
handling. Added regression cases before changing the helper (red log: two failures), then replaced
the clock comparison with one timer covering the reuse probe and readiness polling. Timeout and
child exit interrupt and abort an in-flight probe; final cleanup clears the timer. The deadline
disposes the owned child before rejection. The focused suite has 39 passing tests; the complete
spur-check has 3,246 passing tests and zero failures, and the ten-package build passes.

Artifacts: `.spur/run/verify-0123-0130/kev-regression-red.log` and `kev-regression-green.log` (line 1 onward),
`.spur/run/0128-verify-answer.txt` and `.spur/run/0128-verdict.json` (line 1 onward), and the refreshed
`.spur/run/0128-kev-server-e2e.json:1-24`. Both stub-uv and real-uv E2E rows show no surviving process;
the real-uv row also shows no surviving grandchild. The documented SIGKILL-only ceiling remains.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/ai-decision/src/providers/kev-server.ts:21-102` exposes the specified options and defaults; provider tests and process E2E pass. Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0128-verify-answer.txt` line 1 onward and `.spur/run/0128-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `packages/ai-decision/src/providers/kev-server.ts:148-177`; `packages/ai-decision/tests/providers/kev-server.test.ts:77-132` verifies exact ProcessExecutor argv, cwd, env and overrides. |
| R3 | MET | `packages/ai-decision/src/providers/kev-server.ts:108-140,249-267`; `packages/ai-decision/tests/providers/kev-server.test.ts:133-171,188-237` verifies readiness, early exit, timeout and hung probes. Two new regression cases failed before the fix and now pass; one timer and abort signal cover all probes. |
| R4 | MET | `packages/ai-decision/src/providers/kev-server.ts:181-210`; `packages/ai-decision/tests/providers/kev-server.test.ts:268` and process E2E exercise immediate drain and oldest-dropped ring copies. |
| R5 | MET | `packages/ai-decision/src/providers/kev-server.ts:103-106`; `packages/ai-decision/tests/providers/kev-server.test.ts:171` verifies invalid checkout before probes or spawns. |
| R6 | MET | `packages/ai-decision/src/providers/kev-server.ts:140-147`; `packages/ai-decision/tests/providers/kev-server.test.ts:238` verifies reuse, null pid and no-op dispose. |
| R7 | MET | `packages/ai-decision/src/providers/kev-server.ts:222-247`; `packages/ai-decision/tests/providers/kev-server.test.ts:248` exercises escalation, repeated/concurrent disposal and exited-child no-op. |
| R8 | MET | `packages/ai-decision/tests/kev-server.e2e.test.ts:115-145` runs real uv containment; verification run `.spur/run/0128-kev-server-e2e.json` lines 1-24 records no surviving parent or grandchild. SIGKILL-only containment remains the explicitly accepted ADR-046 ceiling (`docs/design/kev-server-lifecycle.md:65-73`). |
| R9 | MET | `packages/ai-decision/src/index.ts:24` exports the lifecycle surface; typecheck, build and static export audit pass. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — startKevServer spawns kev.serve through ProcessExecutor and resolves once /v1/models answers | MET | test | `packages/ai-decision/src/providers/kev-server.ts:148-177`; `packages/ai-decision/tests/providers/kev-server.test.ts:77-132` verifies exact ProcessExecutor argv, cwd, env and overrides. |
| AC2 — Early exit or readiness timeout fails with DecisionConnectionError and leaves no child running | MET | test | `packages/ai-decision/src/providers/kev-server.ts:108-140,249-267`; `packages/ai-decision/tests/providers/kev-server.test.ts:133-171,188-237` verifies readiness, early exit, timeout and hung probes. Two new regression cases failed before the fix and now pass; one timer and abort signal cover all probes. |
| AC3 — dispose stops the server with SIGTERM then SIGKILL, idempotently, without orphaning the python child | MET | test | `packages/ai-decision/src/providers/kev-server.ts:222-247`; `packages/ai-decision/tests/providers/kev-server.test.ts:248` exercises escalation, repeated/concurrent disposal and exited-child no-op. `packages/ai-decision/tests/kev-server.e2e.test.ts:115-145` runs real uv containment; verification run `.spur/run/0128-kev-server-e2e.json` lines 1-24 records no surviving parent or grandchild. SIGKILL-only containment remains the explicitly accepted ADR-046 ceiling (`docs/design/kev-server-lifecycle.md:65-73`). |
| AC4 — Server output is drained into a bounded buffer so a chatty server never blocks | MET | test | `packages/ai-decision/src/providers/kev-server.ts:181-210`; `packages/ai-decision/tests/providers/kev-server.test.ts:268` and process E2E exercise immediate drain and oldest-dropped ring copies. |
| AC5 — Misconfiguration is rejected before any spawn | MET | test | `packages/ai-decision/src/providers/kev-server.ts:103-106`; `packages/ai-decision/tests/providers/kev-server.test.ts:171` verifies invalid checkout before probes or spawns. |
| AC6 — An already-running server at baseURL is reused instead of spawned | MET | test | `packages/ai-decision/src/providers/kev-server.ts:140-147`; `packages/ai-decision/tests/providers/kev-server.test.ts:238` verifies reuse, null pid and no-op dispose. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0128 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `providers/kev-server.ts:21,53,84` (options, handle, `startKevServer` with the documented defaults); barrel export at `src/index.ts:24`. |
| R2 | MET | `kev-server.ts:139-162` — the single `runStreaming` spawn with `--run`/`--fallback`, `cwd`, `label`, `KEV_API_KEY` only for a real key; default `NodeProcessExecutor`; no banned platform API. |
| R3 | MET | `kev-server.ts:114-124,234-256` — `/v1/models` readiness, retried failures, early-exit and deadline errors with the output tail, one deadline. |
| R4 | MET | `kev-server.ts:169-201` — immediate drain into a bounded ring, copied `output()`, swallowed drain errors. |
| R5 | MET | `kev-server.ts:111-113` — `kevDir`/`pyproject.toml` guard before any effect. |
| R6 | MET | `kev-server.ts:126-136` — reuse on a 200 with a no-op dispose and a never-settling `exited`. |
| R7 | MET | `kev-server.ts:203-231` — SIGTERM→SIGKILL with a memoised, never-throwing dispose. |
| R8 | MET | `kev-server.ts:209-211` `ponytail:` ceiling, `docs/design/kev-server-lifecycle.md:68-72`, and the executed `real-uv` containment row in `.spur/run/0128-kev-server-e2e.json`. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — spawns kev.serve through ProcessExecutor and resolves once /v1/models answers | MET | test | `tests/providers/kev-server.test.ts` (argv/cwd/env, readiness) + `tests/kev-server.e2e.test.ts` stub-uv case |
| AC2 — early exit or readiness timeout fails with DecisionConnectionError, no child left | MET | test | `kev-server.ts:234-256`; the early-exit and deadline unit cases |
| AC3 — dispose stops SIGTERM→SIGKILL, idempotently, without orphaning python | MET | test | `kev-server.ts:203-231`; escalation/memoisation unit cases + the executed `real-uv` row (both pids gone) |
| AC4 — output drained into a bounded buffer | MET | test | ring unit case (50 → 5) and stub-uv E2E (~1 MB → ≤ 20 lines) |
| AC5 — misconfiguration rejected before any spawn | MET | test | the `DecisionConfigError('kevDir')` case with zero probes and zero spawns |
| AC6 — an already-running server is reused | MET | test | the reuse case asserting the handle shape and zero `runStreaming` calls |

#### SECUA

- **Security** — the child env carries only the caller's `env` plus `KEV_API_KEY` for a real key; no
  `process.env` read, no shell interpolation, argv built as an array.
- **Error handling** — every failure path is a typed `DecisionError`; the timeout path disposes before
  rejecting; `dispose` and the drains never throw.
- **Concurrency** — `dispose` is memoised so concurrent calls share one shutdown; the readiness loop
  races one deadline against the exit, not a timer per poll.
- **Testability** — executor, fileSystem and fetch are injected, so the unit suite spawns nothing and
  the E2E is the only real-process case.

#### Architecture depth

One module, one seam (`runStreaming`) and one handle: no supervisor abstraction for a single
consumer, and the readiness/output/dispose policy is visible in one file. The containment ceiling is
recorded where the escalation happens and in the satellite, so the upgrade path (a process-group
option on `runStreaming`) is named rather than implied.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P4 | SIGKILL reaches only the `uv` pid; a python grandchild can outlive a stuck SIGTERM. | accepted; documented in code + satellite, upgrade is a ts-runtime process-group option |
| P4 | `packages/ai-runner/tests/model-health-probe.test.ts` leaves `globalThis.fetch` replaced process-wide. | accepted as pre-existing; the E2E uses `node:http`; a test-isolation cleanup deserves its own task |
| P4 | The live probe stays opt-in (`KEV_LIVE_DIR`) and logs its skip reason. | accepted (no `.skip`) |

No open P1–P3. Verification evidence: `bun run spur-check` clean (554 files, 14 typechecks, 3,239
tests, both rule presets, 60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T01:22:40.579Z todo → wip (system)
- 2026-12-03T01:23:33.834Z wip → testing (system)
- 2026-12-03T01:23:34.833Z testing → done (system)

