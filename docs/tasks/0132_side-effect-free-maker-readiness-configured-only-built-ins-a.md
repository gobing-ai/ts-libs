---
schema_version: 1
name: Side-effect-free maker readiness, configured-only built-ins and a supervisable kev-local spawn
status: todo
template: feature-impl
created_at: 2026-12-03T05:07:12.316Z
updated_at: "2026-12-03T05:21:31.097Z"
feature_id: O

priority: P2
estimate_hours: 4
dependencies: ["0131"]
---

## 0132. Side-effect-free maker readiness, configured-only built-ins and a supervisable kev-local spawn

### Background

Requested by Spur (task 1529, 2026-12-02) under the same boundary: ts-libs owns provider readiness, and consumers own policy.

**Readiness is not queryable.** `DecisionMakerRegistry` pre-registers all eight `BUILTIN_MAKER_NAMES` (`packages/ai-decision/src/registry.ts:23-32`, registration at `:90-154`). A built-in without its credential fails only at `resolve` (for example `typesafe` at `:91-93` and `clef` at `:135-140`). A consumer that lists only usable makers has two options:

- Construct with `builtins: false` and re-implement each env gate. Per the requester, Spur's `decision-service.ts` does this (`clefCredentials` plus the env-key checks). That is an external repo and was not verified here.
- Resolve each built-in just to probe it, which runs factories and can spawn processes.

**kev-local's library-owned process cannot be supervised.** With `autoStart`, the built-in spawns Kev through `startKevServer` (`registry.ts:96-119`, ADR-046 at `docs/00_ADR.md:969`). `KevServerHandle` exposes `pid`, `reused` and `exited` (`packages/ai-decision/src/providers/kev-server.ts:52-66`), but the built-in keeps the handle internal. A consumer with a process supervisor (Spur K46) cannot record or reap the child, so a crashed consumer can orphan it.

**Refine corrections (2026-12-02)**

- "`kev-local` has no static requirement" (Design) → with `autoStart` set, `kevDir` is required: `startKevServer` throws `DecisionConfigError` without it (`kev-server.ts:104-106`). → kev-local's requirement is "no `autoStart`, or `autoStart.kevDir` is a non-empty string". The `pyproject.toml` disk check stays in the factory, so `configured()` touches no filesystem.
- "`laya-local` needs `modelDir ?? LAYA_MODEL_DIR` (after the sibling laya task)" → this depends on task 0131's resolution order, and both tasks edit the `laya-local` factory (`registry.ts:129-134`), but `dependencies[]` was empty. → Added dependency 0132 → 0131. laya-local's requirement is "`agent` or `modelDir` option or `LAYA_MODEL_DIR`", as frozen in 0131 Design.
- "Call `onSpawn` from the built-in right after `startKevServer` resolves" → `startKevServer` resolves only after readiness, which can take up to `readyTimeoutMs = 600_000` (`kev-server.ts:93`). A consumer crash in that window orphans an unrecorded child, which defeats R3. → `onSpawn` moves into `KevServerOptions` and fires inside `startKevServer` right after `executor.runStreaming` returns (`kev-server.ts:157-180`), with `{ pid, exited }`; the full handle does not exist yet. It reaches the built-in through the existing `autoStart` spread (`registry.ts:104-107`), so the registry needs no code change for R3, and direct `startKevServer` callers get it too.
- "`only: 'configured'` filters at construction" → this reads the environment at construction, but the existing invariant (`registry.ts:52-53,87-88`) says built-ins never read env at construction. → Stated as an explicit opt-in exception: env is read once at construction only when `only === 'configured'`. The default path stays lazy.
- AC2 "`clef`, `gemini`, `openai` and `typesafe` are absent" → `laya-local` is also unconfigured without `agent`/`modelDir`/`LAYA_MODEL_DIR`; `kev-local`, `llm-agent` and `fm-local` remain. → AC1/AC2 now name the exact expected sets.
- R4 "decision-hub status/readiness docs if they enumerate built-ins" → the one enumeration found is `docs/design/ai-decision-catalog.md:221` ("Pre-registers all eight"). → R4 names it explicitly.
- Line refs: `:18-30` → `:23-32`; kev-server handle `:53-61` → `:52-66`.

### Requirements

- [ ] R1. Add a side-effect-free readiness query, `registry.configured(): string[]`, in registration order. It returns the registered names whose static configuration is satisfied (credential, env value or required option present) without running a factory, touching the network or filesystem, or spawning. Each built-in declares its requirement in the same spec entry as its factory, so the check and the factory cannot drift. Custom registrations always count as configured.
- [ ] R2. Add a construction option `builtins: { ..., only?: 'configured' | readonly BuiltinMakerName[] }`. `'configured'` registers only the built-ins that R1 deems configured, evaluated once at construction. A name list registers exactly those, in `BUILTIN_MAKER_NAMES` order; an unknown name throws `DecisionRegistryError`. When `only` is omitted, all eight stay registered and no env is read at construction, so existing callers are unchanged.
- [ ] R3. Make the library-spawned Kev server supervisable. Add `KevServerOptions.onSpawn?: (child: { pid: number; exited: Promise<number | null> }) => void`. `startKevServer` calls it exactly once, synchronously right after the spawn and before readiness polling. It is never called for a reused server or a failed spawn, and an error it throws is caught and ignored. It flows to `kev-local` through `autoStart`. Document that consumers with their own supervisor should leave `autoStart` unset and run Kev themselves (ADR-045 mode).
- [ ] R4. Update the README registry section (`packages/ai-decision/README.md`), `docs/design/ai-decision-catalog.md:221`, the CHANGELOG, and add a dated ADR-046 amendment for R3.

**Out of scope / non-goals:** runtime health probes (reachability, model presence, platform checks: `llm-agent`, `fm-local` and an un-started `kev-local` stay "configured" and surface `no-backend` at ask time), per-call readiness, process-group kill (the existing ADR-046 ceiling), and any change to `has`/`names`/`register`/`resolve` semantics.

### Acceptance Criteria

- [ ] AC1 — Readiness is answered without running factories (req: R1)
  Given `builtins: { env: { GEMINI_API_KEY: 'k' } }`, a custom `register('mine', spy)`, and `kev-local` `autoStart` with fake `executor`/`fetch`/`fileSystem` spies, When `registry.configured()` is called, Then it returns exactly `['kev-local', 'llm-agent', 'fm-local', 'gemini', 'mine']`, and no factory spy, executor, fetch or filesystem spy was invoked; with `autoStart: { kevDir: '' }` `kev-local` is absent (`packages/ai-decision/tests/registry.test.ts`).
- [ ] AC2 — Only configured built-ins are registered on request (req: R2)
  Given `builtins: { env: {}, only: 'configured' }`, When `names()` is read, Then it is `['kev-local', 'llm-agent', 'fm-local']` (`typesafe`, `laya-local`, `clef`, `gemini`, `openai` absent); given `only: ['gemini', 'typesafe']` it is `['typesafe', 'gemini']`; given `only: ['nope']` construction throws `DecisionRegistryError`; and with no `only`, all eight are present and an env getter spy was not read at construction (`packages/ai-decision/tests/registry.test.ts`).
- [ ] AC3 — A library-spawned Kev server reports its pid (req: R3)
  Given `startKevServer` with an `onSpawn` spy, a fake executor child with pid `5555` and a readiness probe that never answers 200, When the server is spawned, Then `onSpawn` was called once with `pid: 5555` **before** readiness resolved (asserted while the start promise is still pending); a reused server (first probe 200) never calls it; an `onSpawn` that throws does not reject startup (`packages/ai-decision/tests/providers/kev-server.test.ts`).

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-03T05:21:21.750Z

- **`onSpawn` placement (closed).** It lives in `KevServerOptions` and fires at spawn time, not after `startKevServer` resolves. Firing after readiness would leave a window of up to 600 s with an unrecorded child.
- **Construction-time env read under `only: 'configured'` (closed).** Accepted as an explicit opt-in. Callers wanting fresh readiness later call `configured()` on a default registry.
- **Filesystem in readiness (closed).** `configured()` checks only the static presence of `kevDir`/`modelDir`. Existence checks stay in the factories, so the query has no I/O.
- **Ordering vs 0131 (closed).** 0132 depends on 0131. The laya-local requirement uses 0131's frozen resolution order (`agent` → `modelDir` → `LAYA_MODEL_DIR`).

### Design

- **Spec table (frozen, private to `registry.ts`).** Replace the eight inline `register` calls with `const specs: Record<BuiltinMakerName, BuiltinSpec>`, built in the constructor over `providerOptions` and the lazy `env()`:
  ```ts
  interface BuiltinSpec {
      /** Pure: reads options/env only. Returns the first missing env/option name, or undefined when configured. */
      missing(): string | undefined;
      /** The existing factory body; it calls `missing()` first and throws `missing(name, key)` on a gap. */
      create(): DecisionMaker | Promise<DecisionMaker>;
  }
  ```
  Per-name `missing()`:

  | Name | `missing()` |
  |---|---|
  | `typesafe` | `opts.apiKey ?? env().TYPESAFE_API_KEY` empty → `'TYPESAFE_API_KEY'` |
  | `kev-local` | `autoStart !== undefined && !autoStart.kevDir` → `'kevDir'` |
  | `llm-agent`, `fm-local` | always `undefined` |
  | `laya-local` | no `agent` and `opts.modelDir ?? env().LAYA_MODEL_DIR` empty → `'LAYA_MODEL_DIR'` (0131) |
  | `clef` | `accountId` → `'CLOUDFLARE_ACCOUNT_ID'`, then `apiToken` → `'CLOUDFLARE_API_TOKEN'` |
  | `gemini` / `openai` | `opts.apiKey ?? env().GEMINI_API_KEY` / `OPENAI_API_KEY` |

  `create()` calls `missing()` and throws the existing `missing(name, key)` error (`registry.ts:62-64`), so error messages stay byte-identical. That keeps existing registry tests green unchanged.
- **Registration.** The registry keeps a private `readonly builtinMissing = new Map<string, () => string | undefined>()`. The constructor iterates `BUILTIN_MAKER_NAMES` in order, filtered by `only`: a name list validated against `BUILTIN_MAKER_NAMES` (unknown → `DecisionRegistryError`), or `'configured'` → `spec.missing() === undefined`. Each kept name runs `register(name, spec.create)` and `builtinMissing.set(name, spec.missing)`.
- **`configured()`**: `this.names().filter((n) => this.builtinMissing.get(n)?.() === undefined)`. Custom names have no entry, so they pass.
- **Types.** `BuiltinMakerOptions` gains `readonly only?: 'configured' | readonly BuiltinMakerName[]`. No new exports beyond that field and the method.
- **`onSpawn`.** In `kev-server.ts`, add the option to `KevServerOptions` (documented as "called once right after spawn, before readiness; not for a reused server"). After the `runStreaming` try/catch (`:157-180`), run `try { options.onSpawn?.({ pid: child.pid, exited: child.exited }) } catch { /* consumer bug must not break startup */ }`. Pass the raw `child.exited`, not the internal `exited` chain. The registry needs no change: `autoStart` is already spread into `startKevServer` (`registry.ts:104-107`).
- **Anti-patterns.** `configured()` must not call `resolve`, run `create`, read the filesystem, or `fetch`. Do not duplicate env-key literals between `missing()` and `create()`. Do not change the `BUILTIN_MAKER_NAMES` order or the error message text. Do not export `BuiltinSpec`.
- **Dependency.** This assumes task 0131 has landed the `laya-local` `modelDir`/`LAYA_MODEL_DIR` resolution. Implement on top of it and fold its factory into the spec table without changing its behaviour.

### Plan

0. Precondition: task 0131 is `done` (both tasks edit the `laya-local` factory in `registry.ts`). Task 0130 (`wip`) has no file overlap.
1. Write failing tests first: AC1 and AC2 in `tests/registry.test.ts`, reusing the `kev-local autoStart` harness at `:366-418`; AC3 in `tests/providers/kev-server.test.ts`.
2. Refactor the built-in registration into the `BuiltinSpec` table with `missing()`/`create()`. The existing registry tests must pass unchanged (R1 drift guard).
3. Implement `configured()` (R1) and the `only` option (R2). AC1 and AC2 pass.
4. Add `KevServerOptions.onSpawn` in `startKevServer` (R3). AC3 passes.
5. Update the README registry section, `docs/design/ai-decision-catalog.md:221` and the CHANGELOG, and add the ADR-046 amendment (R4).
6. Run `bun run spur-check` and `bun run build` from the root, and confirm `git status` shows only intentional changes.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Feature O; ADR-045/046 (`docs/00_ADR.md:953-990`); `docs/design/ai-decision-catalog.md:221`.
- Depends on task 0131 (laya-local `modelDir` resolution).
- Concurrent: task 0130 (`wip`, npm deprecation; no file overlap).

### History

- 2026-12-03T05:07:24.951Z backlog → todo (system)

