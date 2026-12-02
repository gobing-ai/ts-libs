---
schema_version: 1
name: Wire kev-local autoStart into the registry and document ADR-046
status: todo
template: feature-impl
created_at: 2026-12-02T21:01:32.188Z
updated_at: "2026-12-02T21:42:02.349Z"
feature_id: O5
priority: P2
tags:
  - ai-decision
  - kev
  - registry
  - docs

estimate_hours: 3
dependencies: ["0128"]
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

- [ ] R1. `BuiltinProviderOptions['kev-local']` becomes `KevProviderOptions & { autoStart?: KevServerOptions }`.
- [ ] R2. With `autoStart` set, the `kev-local` factory:
  - awaits `startKevServer({ ...(apiKey !== undefined ? { apiKey } : {}), ...autoStart })`;
  - builds `createKevProvider({ ...kevOptions, baseURL: server.baseURL })`;
  - wraps it so `dispose: async () => { await provider.dispose?.(); await server.dispose(); }`.

  `await maker.dispose()` therefore resolves only after the server process has exited.
- [ ] R3. Without `autoStart`, resolving `kev-local` never calls `startKevServer`. baseURL is the explicit option, then `env.KEV_BASE_URL`, then the default. Registry construction never spawns, probes or reads env.
- [ ] R4. Two concurrent resolves and one repeated resolve start exactly one server; registry memoisation already guarantees this (`registry.ts:196-206`). When `startKevServer` rejects, the hub reports `reason: 'no-backend'` for `kev-local`, a catalog chain falls through, and the next resolve starts afresh.
- [ ] R5. With an apiKey other than `'local'`, the spawned child's env has `KEV_API_KEY=<apiKey>`, and provider requests carry `Authorization: Bearer <apiKey>`.
- [ ] R6. The `packages/ai-decision/README.md` kev-local section documents:
  - an `autoStart` example (`kevDir`, `run`, `port`);
  - the first-run cost of uv sync plus checkpoint download, with `readyTimeoutMs` guidance and optional pre-syncing;
  - `uvPath` for service PATHs;
  - reuse of a server that is already running;
  - that `maker.dispose()` stops the server, and the SIGKILL-orphan ceiling;
  - a caller-run server (launchd/systemd) as the production alternative.
- [ ] R7. Check the ADR-045 amendment line and the ADR-046 text against the shipped surface. Flip ADR-046's Status to `Accepted`, the satellite's `status:` to `built` (dropping the "not yet built" line), and the `docs/04_DESIGN.md` row to built, per `docs/99_PROJECT_CONSTITUTION.md`.

### Acceptance Criteria

- [ ] AC1 — kev-local autoStart starts the server on first resolve and stops it with the maker
- [ ] AC2 — ADR-045 and the ai-decision README record opt-in lifecycle ownership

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
