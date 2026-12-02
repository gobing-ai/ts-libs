---
schema_version: 1
name: Register eight lazy built-in providers including kev-local
status: todo
template: feature-impl
created_at: 2026-12-02T19:56:58.317Z
updated_at: "2026-12-02T20:32:39.786Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - registry
  - kev

dependencies: ["0123", "0124", "0125"]
estimate_hours: 5
---

## 0126. Register eight lazy built-in providers including kev-local

### Background

Wires every provider into DecisionMakerRegistry as a lazy built-in, and adds kev-local as the local fallback (ADR-045). kev-local is the TypeSafe provider pointed at a caller-run Kev server (`kev.serve`, http://127.0.0.1:8008, model `kev-latest`; jaredpalmer/kev-0.8b, Kev 1.0). Server lifecycle is out of scope (feature O5).

Implements: R3 (every embedded provider is a named built-in maker that DecisionHub can chain); R9 (kev-local speaks the TypeSafe System One wire to a local Kev server).

Design: docs/design/ai-decision-consolidation.md (ADR-043/044/045).

Rubric: E4 D1 L1 C2 R1 = 9 → decompose (integration point; depends on T1–T3).

**Refine corrections (2026-12-02)**

1. **Connection refusal reason (premise wrong).** R2 and ADR-045 say a refused connection "surfaces as DecisionBackendError (hub reason no-backend)". In the current tree:
   - the TypeSafe provider maps the SDK `APIConnectionError` to `DecisionConnectionError` (`ai-decision/src/typesafe-driver.ts:248-249`);
   - the hub classifies any throw inside `ask` other than `DecisionConfigError`/`DecisionTimeoutError` as `'error'` (`hub.ts:592-596`).

   So kev-local down would report `reason: 'error'`. The chain still advances, since `failed` covers `error` (`hub.ts:512`), but the AC's `no-backend` claim would fail. The fix is one classification line: `DecisionConnectionError` → `'no-backend'`, because an unreachable backend *is* "no backend". This also reclassifies hosted-provider connection failures from `error` to `no-backend`, which is recorded for the 0127 CHANGELOG. ADR-045's wording is corrected to `DecisionConnectionError`.
2. **R6 already done.** The fm-local/laya-local wiring that imported ts-decision-fm/ts-laya-mlx was removed by 0123 (fm moved in-package, laya bridge deleted) and 0125 (`createLayaProvider`). This task only rewires `laya-local` to `providerOptions['laya-local'].agent`.
3. **Option model simplified.** The planned shape had `providerOptions?: Partial<Record<BuiltinName, unknown>>` plus a deprecated `driverOptions` synonym. `unknown` loses type safety, and Robin chose hard removal (2026-12-02). Instead, `providerOptions` is a per-name typed interface, and the interim 0123 `makerOptions` transport bag and `driverOptions` are removed outright (breaking; recorded for 0127). The design satellite § Registry built-ins is updated to match.
4. **Injectable env.** The env must be injectable for tests without mutating `process.env`. `BuiltinMakerOptions.env?: Record<string, string | undefined>` defaults to `getProcessEnv()` (`packages/runtime/src/config.ts:96`) and is read inside each factory, never in the constructor.
5. **Registry semantics unchanged.** Memoisation and concurrency stay as they are: a failed factory stays un-memoised and a pending resolve is shared (`registry.ts:95-101`). The existing `registry.test.ts` and `hub.test.ts` must pass unmodified apart from option renames.

### Requirements

- [ ] R1. `providers/kev.ts` exports `createKevProvider(options?: KevProviderOptions): DecisionProvider`.
  - Built as `{ ...createTypesafeProvider({ apiKey, baseURL, model, timeoutMs, fetch }), name: 'kev-local' }` with defaults `baseURL = 'http://127.0.0.1:8008'`, `model = 'kev-latest'`, `apiKey = 'local'`.
  - The per-call `model` still wins, exactly as in typesafe.
- [ ] R2. A refused connection to Kev surfaces as `DecisionConnectionError`. `DecisionHub` classifies `DecisionConnectionError` thrown during ask as `reason: 'no-backend'`; the classification at `hub.ts:592-596` gains one `instanceof` branch.
- [ ] R3. `new DecisionMakerRegistry()` pre-registers `typesafe`, `kev-local`, `llm-agent`, `fm-local`, `laya-local`, `clef`, `gemini`, `openai`, in that order (`names()` returns this order). No factory runs before the first `resolve`.
- [ ] R4. `BuiltinMakerOptions = { providerOptions?: BuiltinProviderOptions; env?: Record<string, string | undefined> }`. `makerOptions` and `driverOptions` are removed.
  - Explicit options win, then env. Env fallbacks: `TYPESAFE_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `KEV_BASE_URL`.
  - env is read inside the factory, with a default of `getProcessEnv()`.
- [ ] R5. A missing credential (typesafe/clef/gemini/openai) or a missing `laya-local` agent → `DecisionConfigError` thrown from the factory → hub `reason: 'no-backend'`.
- [ ] R6. Catalog chain `["kev-local", "llm-agent"]` with kev refused and llm-agent unavailable: the hub records both attempts in order, each with `no-backend` or `error`, and returns the declared fallback. With llm-agent answering, it returns llm-agent's answer.
- [ ] R7. Export `createKevProvider`, `KevProviderOptions`, `BuiltinProviderOptions` and `BUILTIN_MAKER_NAMES` from the main barrel.

### Acceptance Criteria

- [ ] AC1 — Every embedded provider is a named built-in maker that DecisionHub can chain
- [ ] AC2 — kev-local speaks the TypeSafe System One wire to a local Kev server

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-02T20:32:39.354Z

- **Q: Which hub reason should a refused connection give?** `no-backend`. The hub gains a `DecisionConnectionError` branch, which keeps the typed error and makes the AC's claim true. Rejected alternative: rewording the feature AC to `error`. "Unreachable" is semantically "no backend", and an operator reading the result needs that distinction. (Refine 2026-12-02, --auto.)
- **Q: Keep `driverOptions`/`makerOptions` as deprecated synonyms?** No. They are removed, per Robin's 2026-12-02 hard-removal direction for the breaking 0.9.0. (Refine 2026-12-02, --auto.)
- **Q: Missing typesafe key: `DecisionAuthError` or `DecisionConfigError`?** `DecisionConfigError`, which is consistent with every other built-in. The hub outcome is the same (`no-backend` on resolve). (Refine 2026-12-02, --auto.)

### Design

**Chosen.** kev-local reuses the TypeSafe provider with a local `baseURL`. Kev implements System One unchanged ("the TypeSafe SDK works against it unchanged", hf://models/jaredpalmer/kev-0.8b/README.md), so a second wire client would be duplication (ADR-045). Lazy registry factories keep construction free of env and network (ADR-033/040).

**Rejected.**
- Spawning `kev.serve` from the library: process ownership, deferred to O5.
- An `unknown`-typed `providerOptions` and a deprecated `driverOptions` synonym (correction 3).
- Mapping connection refusal to `DecisionBackendError`: it would lose the existing typed error.

**Frozen signatures.**

```ts
export const BUILTIN_MAKER_NAMES = ['typesafe', 'kev-local', 'llm-agent', 'fm-local', 'laya-local', 'clef', 'gemini', 'openai'] as const;
export type BuiltinMakerName = (typeof BUILTIN_MAKER_NAMES)[number];
export interface KevProviderOptions { baseURL?: string; model?: string; apiKey?: string; timeoutMs?: number; fetch?: typeof fetch }
export interface BuiltinProviderOptions {
  readonly typesafe?: Partial<TypesafeProviderOptions>;
  readonly 'kev-local'?: KevProviderOptions;
  readonly 'llm-agent'?: AgentProviderOptions;
  readonly 'fm-local'?: FmProviderOptions;
  readonly 'laya-local'?: Partial<LayaProviderOptions>;
  readonly clef?: Partial<ClefProviderOptions>;
  readonly gemini?: Partial<GeminiProviderOptions>;
  readonly openai?: Partial<OpenAIProviderOptions>;
}
export interface BuiltinMakerOptions { readonly providerOptions?: BuiltinProviderOptions; readonly env?: Record<string, string | undefined> }
```

**Factory rule.** Each factory is `() => createDecisionMaker({ provider: create<X>Provider(resolved) })`, where `resolved = { ...envDefaults(env), ...providerOptions[name] }`. A required credential that is still empty or absent → `throw new DecisionConfigError('<name>: missing <ENV_NAME>', '<ENV_NAME>')`.

- `kev-local` needs no credential. `KEV_BASE_URL` only overrides `baseURL`.
- `typesafe` keeps today's missing-key behaviour, but via `DecisionConfigError` instead of `DecisionAuthError` (a construction failure, not an auth rejection). Both map to `no-backend` on resolve.

**Hub change** (the only edit outside the registry and providers):

```ts
const reason = !inAsk || error instanceof DecisionConfigError || error instanceof DecisionConnectionError ? 'no-backend' : error instanceof DecisionTimeoutError ? 'timeout' : 'error';
```

**Invariants.**
- Hub chain/shadow/fallback semantics are otherwise unchanged.
- The env is never read at registry construction.
- `register`/`has`/`names` construct nothing.

**Anti-patterns.**
- No per-provider env parsing outside `registry.ts`.
- Do not read `process.env` directly (ADR-011/014; use the injected env or `getProcessEnv`).
- Do not start, probe or health-check Kev.

**Handoff.** 0127 documents the eight names, the env table, the `providerOptions` migration (`makerOptions`/`driverOptions` removed) and the `DecisionConnectionError` → `no-backend` reclassification.

### Plan

1. **Kev provider tests first** (injected fetch). Cases:
   - default request → `http://127.0.0.1:8008/…` with body `model: 'kev-latest'` and a non-empty bearer;
   - `baseURL`/`model` overrides honoured;
   - `name === 'kev-local'`;
   - fetch rejecting with `TypeError('fetch failed')` / ECONNREFUSED → `DecisionConnectionError`.
2. **Implement `createKevProvider`.**
3. **Hub reclassification.** Test intent: a maker whose ask throws `DecisionConnectionError` yields `reason: 'no-backend'` and the chain advances. The existing `error`/`timeout` cases are unchanged.
4. **Rework the registry built-ins** to `BUILTIN_MAKER_NAMES` with typed `providerOptions` and the injected env. Test intent:
   - `names()` order;
   - zero factory runs before `resolve` (spy);
   - env fallback per provider, using `env: {}` vs filled;
   - explicit options beat env;
   - a missing credential / laya agent → `DecisionConfigError` → hub `no-backend`;
   - a failed factory retries on the next resolve.
5. **Hub chain test** `['kev-local','llm-agent']`: both fail → two attempts recorded, then fallback; llm-agent answers → its answer.
6. **Update `docs/00_ADR.md` ADR-045.** Change "DecisionBackendError" to "DecisionConnectionError (hub reason no-backend)".
7. **Gate.** `bun run spur-check` + `bun run build` + `git status`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
