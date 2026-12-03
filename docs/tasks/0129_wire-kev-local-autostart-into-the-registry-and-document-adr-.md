---
schema_version: 1
name: Wire kev-local autoStart into the registry and document ADR-046
status: done
template: feature-impl
created_at: 2026-12-02T21:01:32.188Z
updated_at: "2026-12-03T03:04:41.249Z"
feature_id: O5
priority: P2
tags:
  - ai-decision
  - kev
  - registry
  - docs

estimate_hours: 3
dependencies: ["0128"]
done_forced: "false"
done_reason: unforced close
---

## 0129. Wire kev-local autoStart into the registry and document ADR-046

### Background

Expose the managed server through the `kev-local` built-in. When `providerOptions['kev-local'].autoStart` is set, the first resolve starts the server, and disposing the maker stops it. Also document the opt-in ownership in the ai-decision README. ADR-046 was already written at the design stage; this task flips it to built.

Implements: R7 (kev-local autoStart starts the server on first resolve and stops it with the maker); R8 (ADR-045 and the ai-decision README record opt-in lifecycle ownership).

Depends on: task 0128 (`startKevServer`) and O4 task 0126 (the eight lazy built-ins, typed `BuiltinProviderOptions`, `createKevProvider`).

Design: docs/design/kev-server-lifecycle.md § Registry integration (ADR-046).

Rubric: E2 D1 L1 C1 R1 = 6 → single task.

**Refine corrections (2026-12-02)**
1. **Await the dispose chain.** The satellite sketch used `void server?.dispose()`, which would let `maker.dispose()` resolve before the server exits. `createDecisionMaker`'s dispose already awaits the driver's dispose (`packages/ai-runner/src/decision/decision-maker.ts:281-282`, typed `void | Promise<void>` at `:57`). A `() => Promise<void>` is assignable to the provider's `dispose?(): void` (`packages/ai-runner/src/decision/types.ts:135`), so the wrapper returns the promise.
2. **The status flip target is `Accepted`.** The constitution's status vocabulary has no `Accepted (built)` (`docs/99_PROJECT_CONSTITUTION.md:31,49`).
3. **`uv sync --extra serve` is optional, not a prerequisite.** `uv run --extra serve` syncs on first use. The README instead covers the first-run cost (sync plus checkpoint download) under `readyTimeoutMs`, and mentions pre-syncing as optional.
4. **No new `startKevServer` seam.** `KevServerOptions` already takes `executor`, `fetch` and `fileSystem`, so registry tests inject fakes through `autoStart` itself.
5. **The failure classification does not depend on 0126.** A failed factory surfaces outside `ask`, and `hub.ts:592-596` maps `!inAsk` to `no-backend` today. Registry retry-after-failure is verified at `packages/ai-decision/src/registry.ts:196-206`, where pending is cleared on rejection.

### Requirements

- [x] R1. `BuiltinProviderOptions['kev-local']` becomes `KevProviderOptions & { autoStart?: KevServerOptions }`.
- [x] R2. With `autoStart` set, the `kev-local` factory:
  - awaits `startKevServer({ ...(apiKey !== undefined ? { apiKey } : {}), ...autoStart })`;
  - builds `createKevProvider({ ...kevOptions, baseURL: server.baseURL })`;
  - wraps it so `dispose: async () => { await provider.dispose?.(); await server.dispose(); }`.

  `await maker.dispose()` therefore resolves only after the server process has exited.
- [x] R3. Without `autoStart`, resolving `kev-local` never calls `startKevServer`. baseURL is the explicit option, then `env.KEV_BASE_URL`, then the default. Registry construction never spawns, probes or reads env.
- [x] R4. Two concurrent resolves and one repeated resolve start exactly one server; registry memoisation already guarantees this (`registry.ts:196-206`). When `startKevServer` rejects, the hub reports `reason: 'no-backend'` for `kev-local`, a catalog chain falls through, and the next resolve starts afresh.
- [x] R5. With an apiKey other than `'local'`, the spawned child's env has `KEV_API_KEY=<apiKey>`, and provider requests carry `Authorization: Bearer <apiKey>`.
- [x] R6. The `packages/ai-decision/README.md` kev-local section documents:
  - an `autoStart` example (`kevDir`, `run`, `port`);
  - the first-run cost of uv sync plus checkpoint download, with `readyTimeoutMs` guidance and optional pre-syncing;
  - `uvPath` for service PATHs;
  - reuse of a server that is already running;
  - that `maker.dispose()` stops the server, and the SIGKILL-orphan ceiling;
  - a caller-run server (launchd/systemd) as the production alternative.
- [x] R7. Check the ADR-045 amendment line and the ADR-046 text against the shipped surface. Flip ADR-046's Status to `Accepted`, the satellite's `status:` to `built` (dropping the "not yet built" line), and the `docs/04_DESIGN.md` row to built, per `docs/99_PROJECT_CONSTITUTION.md`.

### Acceptance Criteria

- [x] AC1 — kev-local autoStart starts the server on first resolve and stops it with the maker
- [x] AC2 — ADR-045 and the ai-decision README record opt-in lifecycle ownership

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen: put `autoStart` inside the existing lazy `kev-local` factory. Registry memoisation already gives one start per registry and retries after a failure (`registry.ts:196-206`). The maker's dispose already awaits the provider's dispose (`decision-maker.ts:281-282`). No new registry or maker lifecycle API is needed.

Rejected:
- a registry-level `disposeAll` (no caller needs it; each maker owns its resources);
- starting the server whenever a `kevDir` is discoverable (that breaks opt-in, ADR-046);
- a module-level `startKevServer` injection seam (`KevServerOptions` already carries `executor`, `fetch` and `fileSystem`).

Invariants:
- registry construction stays side-effect free;
- hub chain semantics are unchanged;
- `maker.dispose()` resolves after the server exits.

Anti-patterns:
- `void server.dispose()` (fire-and-forget);
- starting the server outside the awaited factory.

Signature: `BuiltinProviderOptions['kev-local']: KevProviderOptions & { autoStart?: KevServerOptions }`.

### Plan

1. Write the `registry.test.ts` cases first. Use a fake `executor` and `fetch` passed through `autoStart`; the fetch fails the first probe, then returns 200.
   - two concurrent `resolve('kev-local')` → one `runStreaming` call;
   - `maker.dispose()` → SIGTERM sent, and resolves after `exited`;
   - no `autoStart` → zero `runStreaming` calls;
   - a spawn that exits early → hub outcome `no-backend`, then a successful retry on the next resolve;
   - `apiKey 'k'` → child env `KEV_API_KEY=k` and the request header `Bearer k`.
2. Implement the factory change in `registry.ts`.
3. Write the README kev-local section.
4. Flip ADR-046, the satellite and the `04_DESIGN` row to built, per the constitution.
5. Run `bun run spur-check` and `bun run build`.

### Solution

The managed server is now reachable through the `kev-local` built-in, opt-in, and the lifecycle is
documented and marked built.

| Area | Change |
| --- | --- |
| `packages/ai-decision/src/registry.ts:33-37` | `BuiltinProviderOptions['kev-local']` is `KevProviderOptions & { autoStart?: KevServerOptions }` (R1). |
| `…registry.ts:79-104` | The `kev-local` factory awaits `startKevServer({ ...(apiKey ? { apiKey } : {}), ...autoStart })`, builds `createKevProvider({ ...kevOptions, baseURL: server.baseURL })`, and returns a maker over a provider whose `dispose` awaits the provider's dispose **then** `server.dispose()` — so `await maker.dispose()` resolves only after the process exited (R2, correction 1). |
| `…registry.ts:80-84` | Without `autoStart` the factory builds the provider directly, never touches `startKevServer`, and resolves `baseURL` from the explicit option → `env.KEV_BASE_URL` → the default; construction still spawns, probes and reads nothing (R3). |
| `packages/ai-decision/tests/registry.test.ts` (kev-local autoStart suite) | Five cases with an injected executor/fetch/fileSystem: one spawn on first resolve with SIGTERM on dispose; zero spawns without `autoStart`; two concurrent resolves start exactly one server and share the maker; a start that rejects surfaces as the hub's `no-backend` and the next resolve starts afresh (deterministic — a missing checkout, no clock or timer dependence); a real `apiKey` reaches the child env as `KEV_API_KEY` (R4, R5). |
| `packages/ai-decision/README.md` § kev-local (R6) | `autoStart` example (`kevDir`, `run`, `port`); first-run cost of `uv run` sync + checkpoint download under `readyTimeoutMs` with optional pre-sync; `uvPath` for service PATHs; reuse of a running server; `maker.dispose()` stops the server and the SIGKILL-orphan ceiling; a caller-run launchd/systemd server as the production shape; the failure path (`DecisionConnectionError` → `no-backend`) for chains. |
| `docs/00_ADR.md` (ADR-046) | Status `Accepted (design)` → `Accepted` (the constitution's vocabulary has no `Accepted (built)`), text checked against the shipped surface; ADR-045's amendment line already reads `startKevServer`/`autoStart` and is unchanged (R7, correction 2). |
| `docs/design/kev-server-lifecycle.md` | `status: planned` → `built`, "(accepted design — ADR-046; not yet built)" → "(built 2026-12-02 — ADR-046; tasks 0126/0128/0129)". |
| `docs/04_DESIGN.md:34` | The managed-Kev row flips to `built 2026-12-02 — ADR-046, feature O5 (startKevServer + providerOptions['kev-local'].autoStart)`. |

**Gate.** `bun run spur-check` clean (Biome, 14 workspace typechecks, 3,244 tests, both rule presets,
60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

**Residual.** Readiness uses `Date.now()` for its deadline; a frozen clock (a test fake such as
`setSystemTime`) would make the deadline unreachable. Normal operation is unaffected, and the registry
suite deliberately avoids any timer/clock dependence.

Batch re-verification: the earlier frozen-clock residual above is superseded by the 0128 fix pass.
The helper now uses one readiness timer and aborts hung probes on timeout or child exit. Existing
registry/autoStart tests pass in the complete 3,246-test gate; the ten-package build passes.
Fresh evidence: `.spur/run/0129-verify-answer.txt` and `.spur/run/0129-verdict.json` (line 1 onward).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/ai-decision/src/registry.ts:40-41` types the opt-in autoStart option; typecheck passes. Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0129-verify-answer.txt` line 1 onward and `.spur/run/0129-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `packages/ai-decision/src/registry.ts:96-118`, `packages/ai-decision/src/contract/decision-maker.ts:121-122`; `packages/ai-decision/tests/registry.test.ts:419` exercises start and awaited maker disposal. |
| R3 | MET | `packages/ai-decision/src/registry.ts:86-101`; `packages/ai-decision/tests/registry.test.ts:431` verifies no autoStart spawn; env/explicit/default URL precedence is exercised by the existing registry and Kev tests. |
| R4 | MET | `packages/ai-decision/src/registry.ts:186-211`; `packages/ai-decision/tests/registry.test.ts:438-477` verifies memoisation, failed-start hub fallback and fresh retry. |
| R5 | MET | `packages/ai-decision/tests/registry.test.ts:479` verifies child KEV_API_KEY; `packages/ai-decision/tests/providers/kev.test.ts:44-63` verifies request bearer forwarding. |
| R6 | MET | `packages/ai-decision/README.md:44-81` documents autoStart, sync/download budget, uvPath, reuse, awaited disposal, known orphan ceiling and caller-managed production alternative. |
| R7 | MET | `docs/00_ADR.md:967-988`, `docs/design/kev-server-lifecycle.md:3-11`, `docs/04_DESIGN.md:34` match the opt-in built surface. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — kev-local autoStart starts the server on first resolve and stops it with the maker | MET | test | `packages/ai-decision/src/registry.ts:96-118`, `packages/ai-decision/src/contract/decision-maker.ts:121-122`; `packages/ai-decision/tests/registry.test.ts:419` exercises start and awaited maker disposal. `packages/ai-decision/src/registry.ts:186-211`; `packages/ai-decision/tests/registry.test.ts:438-477` verifies memoisation, failed-start hub fallback and fresh retry. |
| AC2 — ADR-045 and the ai-decision README record opt-in lifecycle ownership | MET | command | `packages/ai-decision/README.md:44-81` documents autoStart, sync/download budget, uvPath, reuse, awaited disposal, known orphan ceiling and caller-managed production alternative. `docs/00_ADR.md:967-988`, `docs/design/kev-server-lifecycle.md:3-11`, `docs/04_DESIGN.md:34` match the opt-in built surface. Typecheck, build and static documentation review match. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0129 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `registry.ts:41` — `autoStart?: KevServerOptions` joined to `KevProviderOptions` for `kev-local`. |
| R2 | MET | `registry.ts:97-117` — awaits `startKevServer`, rebuilds the provider on `server.baseURL`, and wraps `dispose` to await the provider then the server. |
| R3 | MET | `registry.ts:99-101` — the no-`autoStart` branch never calls `startKevServer`; `baseURL` precedence unchanged; construction still effect-free. |
| R4 | MET | Memoisation untouched; the concurrent case spawns once, the deterministic failure case yields `no-backend` then a fresh retry. |
| R5 | MET | `registry.ts:110-112` passes the key into the child env as `KEV_API_KEY`, and the provider sends the same bearer. |
| R6 | MET | `packages/ai-decision/README.md` § kev-local covers every required topic (autoStart, first-run cost, `uvPath`, reuse, dispose + ceiling, production shape). |
| R7 | MET | ADR-046 `Accepted`; satellite `status: built` with the built line; `docs/04_DESIGN.md:34` built; ADR-045 amendment matches the shipped surface. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — autoStart starts on first resolve and stops with the maker | MET | test | `registry.ts:97-117`; the five-case `kev-local autoStart` suite in `tests/registry.test.ts` |
| AC2 — ADR-045 and the README record opt-in lifecycle ownership | MET | command+static-ref | `bun run spur-check` green; README § kev-local; ADR-045 amendment + ADR-046 `Accepted` (`docs/00_ADR.md:971`); satellite `status: built` |

#### SECUA

- **Security** — the key travels only into the child env and the provider header; no key is logged.
- **Error handling** — a failed start propagates the typed `DecisionConfigError`/`DecisionConnectionError`
  from `startKevServer`, the hub classifies it `no-backend`, and the factory is not memoised, so a fix
  (checkout present, server reachable) takes effect on the next resolve.
- **Concurrency** — one start per registry from the existing pending-promise memoisation; `dispose`
  awaits both steps, so no caller sees a stopped maker with a live server.
- **Testability** — the executor/fetch/fileSystem fakes arrive through `autoStart` itself; no new seam.

#### Architecture depth

`autoStart` lives inside the existing `kev-local` factory rather than in a registry-level lifecycle
API, so the opt-in is one field on one built-in and the default stays "caller owns the process". The
README distinguishes the managed and caller-run shapes, which is the decision operators actually face.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P4 | Readiness derives its deadline from `Date.now()`; a frozen clock would make the deadline unreachable. | accepted; the registry suite avoids timer/clock dependence |
| P4 | SIGKILL escalation reaches only the `uv` pid (inherited from 0128). | accepted; documented in code and the satellite |
| P4 | `env` defaults to `getProcessEnv()` at first resolve when not injected. | accepted (ADR-046: read lazily) |

No open P1–P3. Verification evidence: `bun run spur-check` clean (3,244 tests, both rule presets,
60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T01:38:03.552Z todo → wip (system)
- 2026-12-03T01:38:58.357Z wip → testing (system)
- 2026-12-03T01:38:59.134Z testing → done (system)

