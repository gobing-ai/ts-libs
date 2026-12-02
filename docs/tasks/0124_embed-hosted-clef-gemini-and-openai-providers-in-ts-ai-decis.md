---
schema_version: 1
name: Embed hosted Clef, Gemini and OpenAI providers in ts-ai-decision
status: todo
template: feature-impl
created_at: 2026-12-02T19:56:58.316Z
updated_at: "2026-12-02T20:30:17.357Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - clef
  - gemini
  - openai

dependencies: ["0123"]
estimate_hours: 6
---

## 0124. Embed hosted Clef, Gemini and OpenAI providers in ts-ai-decision

### Background

Folds the three REST providers (ADR-037/042) into ts-ai-decision over the ts-infra APIClient seam, and adds the clef-omni model that Cloudflare released after the original Clef backend.

Implements: R4 (hosted Clef provider supports clef, clef-flash and clef-omni); R5 (hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs); R10 (every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy).

Design: docs/design/ai-decision-consolidation.md (ADR-043/044/045).

Rubric: E5 D1 L1 C1 R1 = 9 → decompose (distinct review: three vendor wires, independent of the local providers).

**Refine corrections (2026-12-02)**

1. **Move, don't copy.** The original Design said to copy each driver verbatim. That would leave duplicate sources until 0127, against Robin's 2026-12-02 direction (hard removal, no shims). The drivers now move by git mv, and `packages/decision-{clef,gemini,openai}` are deleted in this task. 0127 keeps laya-mlx plus the docs/CHANGELOG sweep.
2. **clef-omni id verified.** The Workers AI id is `@cf/cloudflare/clef-omni`, with model selector `clef-omni` (https://developers.cloudflare.com/workers-ai/models/clef-omni/; Workers AI changelog https://developers.cloudflare.com/changelog/product/workers-ai/). It fits the existing path template `/accounts/${accountId}/ai/run/@cf/cloudflare/${resolvedModel}` (`decision-clef/src/driver.ts:314`), so no path change is needed. The old R2 ("verify at implementation") is closed.
3. **Validation sites.** The Clef model is validated in three places: the type union at `driver.ts:19`, the construction check at `:212-213` and the per-call check at `:231-233`. All three must gain `clef-omni`. Replace the inline comparisons with one `CLEF_MODELS` tuple so the three sites cannot drift.
4. **Option names.** The real option names are `ClefDriverOptions {accountId, apiToken, model?, timeoutMs?, fetch?}` and `Gemini/OpenAIDecisionDriverOptions {apiKey, model?, baseURL?, timeoutMs?, fetch?}`. They match the frozen signatures, with no `maxRetries`. Export names change: `createGeminiDecisionDriver` → `createGeminiProvider`, `createOpenAIDecisionDriver` → `createOpenAIProvider`, `createClefDriver` → `createClefProvider`. There are no deprecated aliases, because these were never ts-ai-decision exports and the old packages are gone.
5. **Registry tests.** Each package's `tests/registry.test.ts` already imports `@gobing-ai/ts-ai-decision` (hub + registry integration). They move with the drivers as `tests/providers/<name>-hub.test.ts`, with imports made local.
6. **Gate breakage from deletion.** Deleting the three packages invalidates these rules in `decision-boundaries.yaml`: `no-{clef,gemini,openai}-driver-import-in-ai-runner` and `no-{clef,gemini,openai}-dependency-in-ai-runner-manifest`. They guard package names that no longer exist, so they are deleted along with their fixtures and hashes. 0123 already re-keyed `scripts/verify-rule-fixtures.ts` off these rules.
7. **Dependencies.** ts-ai-decision currently has no ts-infra dependency (`packages/ai-decision/package.json`). This task adds `@gobing-ai/ts-infra: workspace:*` and its tsconfig paths, which is ADR-012 transitive closure: ts-infra → ts-utils/ts-runtime.
8. **Provider names.** The provider names drift from the built-in names: gemini is `'gemini-decision'` and openai is `'openai-luna'` (driver.ts:270/:264). They are renamed to `'gemini'`/`'openai'`, so that registry name, `DecisionMaker.driver` and hub attempt records agree. This is breaking and is recorded for 0127.

### Requirements

- [ ] R1. git mv `packages/decision-clef/src/driver.ts` → `packages/ai-decision/src/providers/clef.ts`, exporting `createClefProvider`, `ClefProviderOptions` and `ClefModel`.
  - `ClefModel = (typeof CLEF_MODELS)[number]` with `CLEF_MODELS = ['clef', 'clef-flash', 'clef-omni'] as const`.
  - The default stays `clef-flash`.
  - Both the construction-time and the per-call checks use `CLEF_MODELS`. Any other value → `DecisionConfigError(…, 'model')` before a request.
- [ ] R2. Add a source comment on `CLEF_MODELS` citing https://developers.cloudflare.com/workers-ai/models/clef-omni/ for the `@cf/cloudflare/clef-omni` id.
- [ ] R3. git mv the gemini/openai drivers → `providers/gemini.ts` (`createGeminiProvider`, `GeminiProviderOptions`, `GeminiDecisionModel`; POST `/v1beta/decisions`, default `gemini-decision-1`) and `providers/openai.ts` (`createOpenAIProvider`, `OpenAIProviderOptions`, `OpenAIDecisionModel`; POST `/v1/decisions`, default `gpt-6-luna`). Wire bodies are unchanged.
- [ ] R4. ts-ai-decision declares `@gobing-ai/ts-infra: workspace:*` (+ tsconfig paths) and no `@google/genai` or `openai` dependency.
- [ ] R5. 401/403 → `DecisionAuthError`, 429 → `DecisionRateLimitError`, timeout → `DecisionTimeoutError`, malformed JSON / wrong shape → `DecisionBackendError`. Messages stay capped as in the source drivers and never contain the api key/token.
- [ ] R6. Move the three packages' `driver.test.ts` → `tests/providers/{clef,gemini,openai}.test.ts` and `registry.test.ts` → `tests/providers/{clef,gemini,openai}-hub.test.ts`, with imports made local.
- [ ] R7. Delete `packages/decision-{clef,gemini,openai}`: directories, root/package tsconfig paths and bun.lock entries (via `bun install`). Delete the six clef/gemini/openai rules in `decision-boundaries.yaml` with their fixtures and hash entries.
- [ ] R8. Export the three factories, their options types and their model types from the main barrel.

### Acceptance Criteria

- [ ] AC1 — Hosted Clef provider supports clef, clef-flash and clef-omni
- [ ] AC2 — Hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs
- [ ] AC3 — Every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-02T20:30:05.170Z

- **Q: Should clef/gemini/openai be copied now and deleted in 0127, or moved now?** Moved now (git mv), with the packages deleted in this task. This avoids duplicate sources and follows Robin's 2026-12-02 hard-removal direction. (Refine 2026-12-02, --auto.)
- **Q: What is the clef-omni Workers AI id?** `@cf/cloudflare/clef-omni`, verified on 2026-12-02 against https://developers.cloudflare.com/workers-ai/models/clef-omni/.

### Design

**Chosen.** Move each driver (git mv) into `providers/`, rename the factory and options, and swap the contract imports to `../contract/*`. Behaviour is preserved, and the moved tests are the proof (ADR-043).

**Rejected.**
- A shared generic REST provider base. The three wires differ in body shape and error envelope; it would be a premature abstraction.
- Deprecated aliases under the old vendor names. They were never ts-ai-decision exports, and Robin chose hard removal.

**Invariants.**
- No network access and no env read at construction.
- Exactly one APIClient per provider instance.
- The error taxonomy is unchanged.
- No vendor SDK import.

**Frozen signatures.**

```ts
export const CLEF_MODELS = ['clef', 'clef-flash', 'clef-omni'] as const;
export type ClefModel = (typeof CLEF_MODELS)[number];
export function createClefProvider(o: { accountId: string; apiToken: string; model?: ClefModel; timeoutMs?: number; fetch?: typeof fetch }): DecisionProvider; // name: 'clef'
export function createGeminiProvider(o: { apiKey: string; model?: 'gemini-decision-1'; baseURL?: string; timeoutMs?: number; fetch?: typeof fetch }): DecisionProvider; // name: 'gemini'
export function createOpenAIProvider(o: { apiKey: string; model?: 'gpt-6-luna'; baseURL?: string; timeoutMs?: number; fetch?: typeof fetch }): DecisionProvider; // name: 'openai'
```

Provider `name` values equal the registry built-in names that 0126 uses. Today they are `'clef'` (`decision-clef/src/driver.ts:223`), `'gemini-decision'` (`decision-gemini/src/driver.ts:270`) and `'openai-luna'` (`decision-openai/src/driver.ts:264`). Rename the last two to `'gemini'` and `'openai'`. This is observable through `DecisionMaker.driver` and hub attempt records, so it is a breaking change recorded for the 0127 CHANGELOG.

**clef-omni.** It accepts multimodal input upstream, but the neutral contract carries JSON state only. No audio/video input path is added (out of scope; the PRD has no multimodal decision capability).

**Anti-patterns.**
- Do not keep the packages as re-export shells.
- No new `fetch` wrapper; reuse the APIClient as today.
- Do not widen `ClefModel` to `string`.

**Handoffs.** 0126 registers these factories as the `clef`/`gemini`/`openai` built-ins, with env fallback. 0127 records the import renames in the CHANGELOG migration table.

### Plan

1. **Move and rename.** git mv the three drivers + tests into `ai-decision/{src,tests}/providers/`, rename the factories and options, and repoint the imports. Test intent: the moved driver tests pass unchanged apart from names.
2. **clef-omni.** Introduce `CLEF_MODELS` and route the type plus both checks through it. Test intent: a `clef-omni` request hits `…/ai/run/@cf/cloudflare/clef-omni` with body `model: 'clef-omni'`; `clef`/`clef-flash` behave as before; `'clef-pro'` throws `DecisionConfigError` at construction and per call, with zero fetch calls.
3. **Error mapping.** Test intent: for each provider, the injected fetch returns 401, 429, an abort/timeout and malformed JSON, which map to the four errors. Assert that the thrown message does not contain the key/token string.
4. **Dependencies.** Add the ts-infra dependency and paths; run `bun install`.
5. **Delete packages.** Delete the three packages and the six rules, their fixtures and hash entries; run `bun scripts/verify-rule-fixtures.ts`.
6. **Gate.** Add the barrel exports, then `bun run spur-check` + `bun run build` + `git status`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
