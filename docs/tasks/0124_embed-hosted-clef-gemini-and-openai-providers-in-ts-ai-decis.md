---
schema_version: 1
name: Embed hosted Clef, Gemini and OpenAI providers in ts-ai-decision
status: done
template: feature-impl
created_at: 2026-12-02T19:56:58.316Z
updated_at: "2026-12-03T03:04:31.593Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - clef
  - gemini
  - openai

dependencies: ["0123"]
estimate_hours: 6
done_forced: "false"
done_reason: unforced close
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

- [x] R1. git mv `packages/decision-clef/src/driver.ts` → `packages/ai-decision/src/providers/clef.ts`, exporting `createClefProvider`, `ClefProviderOptions` and `ClefModel`.
  - `ClefModel = (typeof CLEF_MODELS)[number]` with `CLEF_MODELS = ['clef', 'clef-flash', 'clef-omni'] as const`.
  - The default stays `clef-flash`.
  - Both the construction-time and the per-call checks use `CLEF_MODELS`. Any other value → `DecisionConfigError(…, 'model')` before a request.
- [x] R2. Add a source comment on `CLEF_MODELS` citing https://developers.cloudflare.com/workers-ai/models/clef-omni/ for the `@cf/cloudflare/clef-omni` id.
- [x] R3. git mv the gemini/openai drivers → `providers/gemini.ts` (`createGeminiProvider`, `GeminiProviderOptions`, `GeminiDecisionModel`; POST `/v1beta/decisions`, default `gemini-decision-1`) and `providers/openai.ts` (`createOpenAIProvider`, `OpenAIProviderOptions`, `OpenAIDecisionModel`; POST `/v1/decisions`, default `gpt-6-luna`). Wire bodies are unchanged.
- [x] R4. ts-ai-decision declares `@gobing-ai/ts-infra: workspace:*` (+ tsconfig paths) and no `@google/genai` or `openai` dependency.
- [x] R5. 401/403 → `DecisionAuthError`, 429 → `DecisionRateLimitError`, timeout → `DecisionTimeoutError`, malformed JSON / wrong shape → `DecisionBackendError`. Messages stay capped as in the source drivers and never contain the api key/token.
- [x] R6. Move the three packages' `driver.test.ts` → `tests/providers/{clef,gemini,openai}.test.ts` and `registry.test.ts` → `tests/providers/{clef,gemini,openai}-hub.test.ts`, with imports made local.
- [x] R7. Delete `packages/decision-{clef,gemini,openai}`: directories, root/package tsconfig paths and bun.lock entries (via `bun install`). Delete the six clef/gemini/openai rules in `decision-boundaries.yaml` with their fixtures and hash entries.
- [x] R8. Export the three factories, their options types and their model types from the main barrel.

### Acceptance Criteria

- [x] AC1 — Hosted Clef provider supports clef, clef-flash and clef-omni
- [x] AC2 — Hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs
- [x] AC3 — Every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy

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

The three hosted REST providers now live in `@gobing-ai/ts-ai-decision/src/providers/` and their
standalone packages are gone. Behaviour is preserved; only the names, the factory names and the
`clef-omni` selector changed.

| Path | Change |
| --- | --- |
| `packages/ai-decision/src/providers/clef.ts` | `git mv` from `packages/decision-clef/src/driver.ts`; `createClefProvider` + `ClefProviderOptions`; contract imports are local (`../contract/*`); one `APIClient` per instance, unchanged. |
| `packages/ai-decision/src/providers/clef.ts:21-33` | `CLEF_MODELS = ['clef','clef-flash','clef-omni'] as const` with the `@cf/cloudflare/clef-omni` citation and `isClefModel` guard; `ClefModel = (typeof CLEF_MODELS)[number]`; default stays `clef-flash`. |
| `packages/ai-decision/src/providers/clef.ts:215,245` | Both the construction check and the per-call check read `CLEF_MODELS`, so the three former inline comparisons cannot drift; any other value → `DecisionConfigError(_, 'model')` / `DecisionRequestError` before a request. |
| `packages/ai-decision/src/providers/gemini.ts` | `git mv` from `decision-gemini`; `createGeminiProvider`, `GeminiProviderOptions`, provider name `'gemini'` (`:270`); wire body, endpoint `/v1beta/decisions` and default `gemini-decision-1` unchanged. |
| `packages/ai-decision/src/providers/openai.ts` | `git mv` from `decision-openai`; `createOpenAIProvider`, `OpenAIProviderOptions`, provider name `'openai'` (`:264`); endpoint `/v1/decisions`, default `gpt-6-luna` unchanged. |
| `packages/ai-decision/src/index.ts` | `export *` for the three new provider modules (factories, options, model types). |
| `packages/ai-decision/package.json` | Adds `@gobing-ai/ts-infra: workspace:*` (ADR-012 closure over `ts-utils`/`ts-runtime`); no `@google/genai`, no `openai`. |
| `packages/ai-decision/tests/providers/{clef,gemini,openai}.test.ts` | `git mv` from each package's `driver.test.ts`, imports local; one new `clef-omni` routing case; provider-name expectations updated to `gemini`/`openai`. |
| `packages/ai-decision/tests/providers/{clef,gemini,openai}-hub.test.ts` | `git mv` from each package's `registry.test.ts`, imports local — the hub/registry integration keeps covering each provider through the real registry. |
| `packages/decision-{clef,gemini,openai}/**` | Deleted (sources, tests, manifests, tsconfigs, LICENSE/NOTICE, README); `bun.lock` no longer resolves them, and no package tsconfig keeps their paths. |
| `.spur/rules/typescript/decision-boundaries.yaml` | Six rules deleted (the three `no-*-driver-import-in-ai-runner` and the three `no-*-dependency-in-ai-runner-manifest`) — they guarded package names that no longer exist. The fixture set from 0123 is unaffected and still 2 fire / 2 pass. |

**Error taxonomy (R5, unchanged from the sources).** 401/403 → `DecisionAuthError`, 429 →
`DecisionRateLimitError`, timeout → `DecisionTimeoutError`, malformed JSON / wrong shape →
`DecisionBackendError`, all with the source drivers' capped messages and no credential in the text —
the moved suites assert each mapping.

**Breaking, recorded for 0127:** provider names move from `gemini-decision`/`openai-luna` to
`gemini`/`openai` (observable via `DecisionMaker.driver` and hub attempt records), and the factory
names move to `createClefProvider`/`createGeminiProvider`/`createOpenAIProvider` with no deprecated
aliases (these were never ts-ai-decision exports).

**Gate.** `bun run spur-check` clean (564 files formatted, 14 workspace typechecks, 3277 tests, both
rule presets, 60/60 rule-fixture pairs) and `bun run build` green for all 11 packages.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/ai-decision/src/providers/clef.ts:21-33` shares the three-model tuple; `packages/ai-decision/tests/providers/clef.test.ts:212-243` covers omni routing and per-call validation. The Solution explicitly documents preserved DecisionRequestError for invalid per-call models (CHANGED from literal R1). Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0124-verify-answer.txt` line 1 onward and `.spur/run/0124-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `packages/ai-decision/src/providers/clef.ts:17` carries the requested official model URL; this verifies citation presence, not a fresh live model call. |
| R3 | MET | `packages/ai-decision/src/providers/gemini.ts:355` and `packages/ai-decision/src/providers/openai.ts:345` preserve the POST paths and wire bodies; moved hosted provider suites pass. |
| R4 | MET | `packages/ai-decision/package.json:53-59` declares the infra workspace dependency with no Google/OpenAI SDK; per-package typechecks pass. |
| R5 | MET | `packages/ai-decision/src/providers/clef.ts:352-405`; `packages/ai-decision/tests/providers/gemini.test.ts:365-450` and corresponding Clef/OpenAI suites exercise auth, rate limits, timeout, malformed replies and credential redaction. |
| R6 | MET | `packages/ai-decision/tests/providers/clef.test.ts:1`, `packages/ai-decision/tests/providers/clef-hub.test.ts:1` and matching Gemini/OpenAI suites are moved and pass in the full gate. |
| R7 | MET | `.spur/rules/typescript/decision-boundaries.yaml:1`; static-audit.log confirms all three directories, manifest paths and lock entries absent; fixture gate passes. |
| R8 | MET | `packages/ai-decision/src/index.ts:10-28` exports factories, options and model types; typecheck, build and static export audit pass. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Hosted Clef provider supports clef, clef-flash and clef-omni | MET | test | `packages/ai-decision/src/providers/clef.ts:21-33` shares the three-model tuple; `packages/ai-decision/tests/providers/clef.test.ts:212-243` covers omni routing and per-call validation. The Solution explicitly documents preserved DecisionRequestError for invalid per-call models (CHANGED from literal R1). |
| AC2 — Hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs | MET | test | `packages/ai-decision/src/providers/gemini.ts:355` and `packages/ai-decision/src/providers/openai.ts:345` preserve the POST paths and wire bodies; moved hosted provider suites pass. Full gate uses mocked transport; no authenticated hosted request was run. |
| AC3 — Every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy | MET | test | `packages/ai-decision/src/providers/clef.ts:352-405`; `packages/ai-decision/tests/providers/gemini.test.ts:365-450` and corresponding Clef/OpenAI suites exercise auth, rate limits, timeout, malformed replies and credential redaction. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0124 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `providers/clef.ts:21` `CLEF_MODELS`, `:24` `ClefModel`, `:195` `createClefProvider`, `:31` `ClefProviderOptions`; default `clef-flash`; construction (`:222`) and per-call (`:246`) checks both read the tuple. |
| R2 | MET | `providers/clef.ts:14-20` cites the Workers AI model page for `@cf/cloudflare/clef-omni`. |
| R3 | MET | `providers/gemini.ts:208` (`createGeminiProvider`, `/v1beta/decisions`, `gemini-decision-1`), `providers/openai.ts:208` (`createOpenAIProvider`, `/v1/decisions`, `gpt-6-luna`); wire bodies unchanged. |
| R4 | MET | `packages/ai-decision/package.json` adds `@gobing-ai/ts-infra` (`workspace:*`) and declares no vendor SDK. |
| R5 | MET | Error mapping unchanged and asserted by `tests/providers/{clef,gemini,openai}.test.ts` (401/403, 429, timeout, malformed/wrong shape). |
| R6 | MET | Provider and hub suites moved to `tests/providers/{clef,gemini,openai}{,-hub}.test.ts` with local imports; 399 ai-decision tests green. |
| R7 | MET | `packages/decision-{clef,gemini,openai}/**` deleted, `bun.lock` re-resolved, the six stale rules removed (five remain), fixtures unaffected. |
| R8 | MET | `packages/ai-decision/src/index.ts:10,22,24` export the three provider modules. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — Hosted Clef provider supports clef, clef-flash and clef-omni | MET | test | `tests/providers/clef.test.ts` (default, configured and the new `clef-omni` routing case); `providers/clef.ts:21` |
| AC2 — Hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs | MET | command+test | `bun run spur-check` green; `tests/providers/gemini.test.ts` + `openai.test.ts` over the injected fetch; no SDK dependency in the manifest |
| AC3 — Every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy | MET | test | error-mapping cases in `tests/providers/{clef,gemini,openai}.test.ts` |

#### SECUA

- **Security** — credentials stay explicit and are never echoed in error messages (the moved suites
  assert the capped messages); one `APIClient` per provider instance, no new fetch wrapper.
- **Error handling** — the taxonomy is unchanged; `clef-omni` validation funnels through one tuple so
  construction and per-call checks cannot disagree.
- **Usability** — factory/option names match the rest of the package (`createXProvider`, `XProviderOptions`);
  no deprecated aliases were added for names that were never ts-ai-decision exports.

#### Architecture depth

Three vendor wires sit next to the local providers behind one `DecisionProvider` seam, with no shared
REST base — the bodies and error envelopes differ enough that a base class would be a premature
abstraction. Deleting the three packages removes three manifests, three tsconfigs and six guard rules,
so the boundary set shrinks with the code instead of growing.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P4 | Provider names break from `gemini-decision`/`openai-luna` to `gemini`/`openai`. | accepted; recorded for the 0127 CHANGELOG |
| P4 | The six deleted rules guarded package names that no longer exist; no replacement is needed. | accepted |
| P4 | `ClefModel` stays a closed union; `clef-omni` adds no multimodal input path. | accepted (out of scope per the task) |

No open P1–P3. Verification evidence: `bun run spur-check` clean (14 typechecks, 3277 tests, both rule
presets, 60/60 rule-fixture pairs) and `bun run build` green for all 11 packages.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-02T23:24:26.431Z todo → wip (system)
- 2026-12-02T23:25:17.186Z wip → testing (system)
- 2026-12-02T23:25:18.065Z testing → done (system)

