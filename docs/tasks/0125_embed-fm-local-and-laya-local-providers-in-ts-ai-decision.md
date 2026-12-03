---
schema_version: 1
name: Embed fm-local and laya-local providers in ts-ai-decision
status: done
template: feature-impl
created_at: 2026-12-02T19:56:58.316Z
updated_at: "2026-12-03T03:04:34.052Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - fm
  - laya

dependencies: ["0123"]
estimate_hours: 4
done_forced: "false"
done_reason: unforced close
---

## 0125. Embed fm-local and laya-local providers in ts-ai-decision

### Background

Replaces the laya-mlx MLX bridge with a structural port over a caller-loaded laya-ts predictor (ADR-044). laya-ts is unpublished and its HF repo ships no ONNX, so no dependency is taken.

Implements: R8 (laya-local adapts a caller-supplied laya-ts agent through a structural predict port). R7 (fm-local) moved to 0123: see correction 1.

Design: docs/design/ai-decision-consolidation.md (ADR-043/044/045).

Rubric: E4 D2 L1 C1 R1 = 9 → decompose (different risk: new adapter over an unpublished upstream, independent of the hosted wires).

**Refine corrections (2026-12-02)**

1. **fm half moved to 0123.** ai-decision depends on ts-decision-fm (`packages/ai-decision/package.json`, `registry.ts:9`). The contract move in 0123 would otherwise create a package cycle, so 0123 now git-mvs the fm sources. Also, decision-fm's `estimate.ts`/`schema.ts` are alias-only re-exports (`estimate.ts:7`, `schema.ts:7-14`), so the planned `providers/fm.ts (+ fm-process.ts)` layout reduces to `providers/fm/{driver,fm-process}.ts`. This task's old R1 and AC1 are removed.
2. **Wrong laya result shape.** The design satellite said `choices`/`scores`/`nouls`. laya-ts v0.5.12 actually returns `SystemOneResult { model: string; answers: Record<string, SystemAnswer>; usage }`, where `SystemAnswer` is discriminated on `type: 'choice'|'score'|'noul'`. The fields are: choice → `choice`, `probabilities`, `confidence`; score → `score`, `legend`, `probabilities`, `confidence`; noul → `noul` (the true-probability), `confidence`. Evidence: `laya-ts/src/agent.ts:46-115` at tag v0.5.12 (github.com/NandhaKishorM/laya).
3. **No model option on predict.** laya-ts `PredictOptions` has no `model` field (`agent.ts:169-195`: `lang`, `hooks`, `onPredictStart`, `onPredictEnd`, `hooksRaise`). The model is fixed by the loaded checkpoint. The planned `options?: { model?: string }` and `createLayaProvider({ model? })` are dropped. The served model comes from `result.model` through `askWithMeta`.
4. **Reuse, don't rewrite.** `packages/laya-mlx/src/driver.ts` already holds both mappings, and its field names match laya-ts `SystemAnswer`:
   - neutral→laya question at :140-175, which mirrors laya-ts `checkQuestion` (`agent.ts:211+`): non-empty `instructions` with fallback text; choice `criteria` = label map; score `criteria` = rubric list; noul `criteria` = `{true,false}`;
   - laya→neutral `mapWorkerAnswer` at :180+, with `normalizeDistribution` and the noul `confidence` drop.

   They move (git mv) into `providers/laya.ts`, and the MLX client code (`native-client.ts`, `worker-client.ts`) is deleted.
5. **Package deletion.** Moving the mapping out leaves laya-mlx empty, so `packages/laya-mlx` is deleted here, together with its remaining rule (`laya-mlx-process-executor-only`), fixtures and the `@johnhenry/laya` lock entries. 0123 already removed the ai-decision optionalDependency, the ADR-041 gate and `resolveBundledLayaDriver`, so old R5's package.json work is done there.
6. **Validation.** laya-ts validates questions itself and throws plain `Error`, so a throw from `predict` is mapped to `DecisionBackendError` (cause kept). Neutral questions are validated first with `validateQuestions`, so a well-formed neutral question never reaches laya invalid.

### Requirements

- [x] R1. `providers/laya.ts` exports `createLayaProvider({ agent }: LayaProviderOptions): DecisionProvider` (`name: 'laya-local'`), `LayaPredictor`, `LayaQuestionDef` and `LayaSystemOneResult`. These are local structural copies of the laya-ts v0.5.12 shapes (correction 2), with no laya-ts import.
- [x] R2. Neutral → laya question mapping is moved (git mv) from `laya-mlx/src/driver.ts:140-175`.
  - Instruction fallbacks: choice 'Select the best matching option.', score 'Evaluate according to the rubric.', noul 'Evaluate whether the proposition is true.'.
  - Criteria: choice criteria = labels map, score criteria = rubric list, noul criteria = `{true: yes, false: no}` only when one of them is set.
  - `null` state → `''`.
- [x] R3. Laya → neutral answer mapping is moved from `mapWorkerAnswer`.
  - choice: `label = choice`, `confidence`, normalized `probabilities`.
  - score: `score`, `confidence`, numeric-keyed `legend`/`probabilities`.
  - noul: `probability = noul`; laya `confidence` is dropped per the `NoulAnswer` contract.
  - Answers are checked with `validateAnswers`. A missing answer or a wrong `type` → `DecisionBackendError`.
- [x] R4. `askWithMeta` returns `servedModel = result.model` when it is a non-empty string, and omits it otherwise.
- [x] R5. `createLayaProvider` with a missing agent, or with an agent lacking a `predict` function → `DecisionConfigError(…, 'agent')`, thrown at construction with no call made. A rejection from `agent.predict` → `DecisionBackendError` with `cause`.
- [x] R6. A recorded fixture pins the mapping: `tests/fixtures/laya-ts-v0.5.12-system-one.json` with one choice, one score and one noul answer, shaped exactly as `agent.ts:46-115`. Probabilities pass through unchanged when they already sum to 1 within 1e-6.
- [x] R7. Delete `packages/laya-mlx` (src, tests, manifest, NOTICE), the root/package tsconfig paths, the bun.lock entries for laya-mlx and `@johnhenry/laya` (via `bun install`), the `laya-mlx-process-executor-only` rule and its fixtures/hashes.
- [x] R8. ts-ai-decision's manifest names none of `laya-ts`, `@johnhenry/laya` or any `mlx` package. Export the laya symbols from the main barrel.

### Acceptance Criteria

- [x] AC1 — laya-local adapts a caller-supplied laya-ts agent through a structural predict port

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-02T20:31:23.785Z

- **Q: Should laya-local forward a model?** No. laya-ts `PredictOptions` has no `model` (`agent.ts:169-195`), and the checkpoint fixes the model. The served model is reported from `result.model`. (Refine 2026-12-02, --auto.)
- **Q: Where does fm-local go?** It moves into 0123, which must cut the ai-decision → decision-fm edge before the contract can move. (Refine 2026-12-02, --auto.)
- **Q: Delete laya-mlx here or in 0127?** Here. Moving the mapping empties the package, and Robin chose hard removal on 2026-12-02.

### Design

**Chosen.** A structural port. The caller loads a laya-ts `Agent` or `Router` (`await Agent.load(dir)`) and passes it in. While laya-ts is off npm, this is the only integration that takes no dependency (ADR-044). The mapping code is moved from laya-mlx, which has been proven against the same field names.

**Rejected.**
- Vendoring laya-ts + onnxruntime: a heavy native dependency, and the weights are not on HF.
- Keeping the MLX bridge: macOS-only, with a Python stack.
- Re-deriving the mappings from scratch: the moved code already handles normalization and legend keys.

**Frozen shapes** (local, no laya-ts import):

```ts
export type LayaQuestionDef = { type: 'choice' | 'score' | 'noul'; instructions: string; criteria?: Record<string, Desc> | string[] | { true?: Desc; false?: Desc } };
export type LayaAnswer =
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
  | { type: 'score'; score: number; legend?: Record<string, Desc>; probabilities: Record<string, number>; confidence: number }
  | { type: 'noul'; noul: number; confidence?: number };
export interface LayaSystemOneResult { model?: string; answers: Record<string, LayaAnswer> }
export interface LayaPredictor { predict(state: unknown, questions: Record<string, LayaQuestionDef>): Promise<LayaSystemOneResult> }
export interface LayaProviderOptions { agent: LayaPredictor }
export function createLayaProvider(options: LayaProviderOptions): DecisionProvider;
```

The result types list only the fields the mapping reads, so the laya-ts objects (which carry extra fields such as `answer_confidence`, `action` and `usage`) stay assignable. A laya-ts `Agent` must satisfy `LayaPredictor` with no cast. `predict(state, questions, opts?)` is compatible because the third parameter is optional.

**Invariants.**
- No process is spawned and no I/O happens in the provider; all inference is the caller's agent.
- No `dispose` (the agent's lifetime is the caller's).
- One `predict` call per `ask`.

**Anti-patterns.**
- Do not import `laya-ts` even as a type.
- Do not add an `optionalDependencies` entry.
- Do not forward a `model` option.

**Handoff.** 0126 wires `laya-local` to `createLayaProvider({ agent: providerOptions['laya-local']?.agent })` and throws `DecisionConfigError` when it is absent. 0127 records `createLayaDriver` → `createLayaProvider({ agent: await Agent.load(dir) })` in the CHANGELOG.

### Plan

1. **Fixture and failing test first.** Write the fixture from `agent.ts:46-115` and the failing mapping tests (choice, score, noul, missing answer, wrong `type`, non-finite noul).
2. **Move the mappings.** git mv the question/answer mapping from `laya-mlx/src/driver.ts` into `providers/laya.ts`, and adapt `mapWorkerAnswer` to read `result.answers[key]`. Test intent: the fixture maps to the expected neutral answers, with probabilities equal when they are normalized.
3. **Provider.** Implement `createLayaProvider` + `askWithMeta`. Test intent: a fake predictor records the question defs it received (instruction fallbacks applied, `null` state → `''`); `servedModel` equals `result.model`; a predictor rejection → `DecisionBackendError`; a missing agent → `DecisionConfigError` before any call.
4. **Type check.** Add a type-level test that a minimal object shaped like the laya-ts `Agent.predict` signature assigns to `LayaPredictor`.
5. **Delete laya-mlx.** Delete `packages/laya-mlx`, its rule, fixtures and hashes; run `bun install`; check that `rg -n "laya-mlx|@johnhenry/laya" packages scripts .spur/rules tsconfig*.json` returns nothing.
6. **Gate.** Add the barrel exports, then `bun run spur-check` + `bun run build` + `git status`.

### Solution

`laya-local` is now a structural port over a caller-loaded `laya-ts` agent: no dependency is taken,
and the retired MLX package is gone.

| Path | Change |
| --- | --- |
| `packages/ai-decision/src/providers/laya.ts` | New provider. `createLayaProvider({ agent })` returns a `DecisionProvider` named `laya-local`; local structural copies of the laya-ts v0.5.12 shapes (`LayaQuestionDef`, `LayaAnswer`, `LayaSystemOneResult`, `LayaPredictor`, `LayaProviderOptions`) — no laya-ts import. |
| `packages/ai-decision/src/providers/laya.ts:96-125` | Neutral → laya question mapping, moved from `laya-mlx/src/driver.ts:143-177`: the three instruction fallbacks, choice criteria = labels map, score criteria = rubric list, noul criteria only when one outcome is set. |
| `packages/ai-decision/src/providers/laya.ts:131-196` | Laya → neutral answer mapping, moved from `mapWorkerAnswer`: choice label/confidence/normalized probabilities; score via argmax of the per-level probabilities (laya reports an expectation), numeric-keyed legend/probabilities; noul = bare probability with laya's confidence dropped. `normalizeDistribution` keeps a distribution that already sums to 1 within 1e-6. |
| `packages/ai-decision/src/providers/laya.ts:203-262` | `ask`/`askWithMeta` validate the neutral questions first, map `null` state to `''` and structured state to JSON, map a `predict` rejection to `DecisionBackendError` with the cause, reject a missing/wrong-`type` answer, run `validateAnswers`, and report `servedModel = result.model` only when laya names one. |
| `packages/ai-decision/src/providers/laya.ts:196-202` | Construction validates the agent (`DecisionConfigError(_, 'agent')`) with no call made; the provider never disposes an agent it does not own. |
| `packages/ai-decision/src/registry.ts` | `driverOptions['laya-local']` now builds `createLayaProvider` instead of throwing the interim bridge error; a missing agent keeps surfacing as `no-backend` through the hub. |
| `packages/ai-decision/tests/providers/laya.test.ts` + `tests/fixtures/laya-ts-v0.5.12-system-one.json` | Ten cases pinning the mapping against a recorded v0.5.12 result (one choice, one score, one noul), the instruction/criteria shapes, state encoding, `servedModel`, the agent guard, the `predict` rejection and the malformed-answer paths. |
| `packages/ai-decision/src/index.ts` | `export *` for the laya module (R8). |
| `packages/laya-mlx/**` | Deleted (MLX clients, worker protocol, manifests, NOTICE, tests); its tsconfig path and `bun.lock` entries are gone, and `laya-mlx-process-executor-only` is removed from `decision-boundaries.yaml` (four rules remain). |

**Not ported, by design:** the MLX Python/native cores and the process bridge — the predictor seam is
the caller's, and no `laya-ts`, `@johnhenry/laya` or `mlx` package appears in the ai-decision manifest.

**Gate.** `bun run spur-check` clean (549 files, 14 workspace typechecks, 3216 tests, both rule
presets, 60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/ai-decision/src/providers/laya.ts:16-62`; `packages/ai-decision/tests/providers/laya.test.ts:37` exercises the structural predictor through the public maker. Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0125-verify-answer.txt` line 1 onward and `.spur/run/0125-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `packages/ai-decision/src/providers/laya.ts:65-113`; `packages/ai-decision/tests/providers/laya.test.ts:101-129` checks instruction fallbacks, criteria and null state. |
| R3 | MET | `packages/ai-decision/src/providers/laya.ts:120-190`; `packages/ai-decision/tests/providers/laya.test.ts:61-89` verifies all three mapped answers. The Solution documents score expectation to rubric-category conversion; missing and wrong-type replies are rejected. |
| R4 | MET | `packages/ai-decision/src/providers/laya.ts:254-257`; `packages/ai-decision/tests/providers/laya.test.ts:131` verifies optional served-model metadata. |
| R5 | MET | `packages/ai-decision/src/providers/laya.ts:198-204,227-235`; `packages/ai-decision/tests/providers/laya.test.ts:147-184` covers invalid agents and predictor rejections with cause. |
| R6 | MET | `packages/ai-decision/tests/fixtures/laya-ts-v0.5.12-system-one.json:1-29`; `packages/ai-decision/tests/providers/laya.test.ts:91` verifies within-tolerance probabilities remain unchanged. |
| R7 | MET | `.spur/rules/typescript/decision-boundaries.yaml:1`; static audit confirms laya-mlx and its lock/config entries, including the obsolete dependency, absent; rule fixture hashes pass. |
| R8 | MET | `packages/ai-decision/package.json:53-59`, `packages/ai-decision/src/index.ts:25`; no Laya/MLX dependency, barrel export and build pass. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — laya-local adapts a caller-supplied laya-ts agent through a structural predict port | MET | test | `packages/ai-decision/src/providers/laya.ts:16-62`; `packages/ai-decision/tests/providers/laya.test.ts:37` exercises the structural predictor through the public maker. `packages/ai-decision/src/providers/laya.ts:120-190`; `packages/ai-decision/tests/providers/laya.test.ts:61-89` verifies all three mapped answers. The Solution documents score expectation to rubric-category conversion; missing and wrong-type replies are rejected. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0125 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `providers/laya.ts:17,28,43,49,53,196` — local structural shapes plus `createLayaProvider({ agent })` named `laya-local`; the module imports only `../contract/*`. |
| R2 | MET | `providers/laya.ts:96-125` (`toLayaQuestion`, moved from `laya-mlx/src/driver.ts:143-177`), instruction fallbacks, criteria shapes, `null` state → `''`. |
| R3 | MET | `providers/laya.ts:131-196` (`mapLayaAnswer`, moved from `mapWorkerAnswer`), `validateAnswers` at `:243`, missing answer (`:230`) and wrong `type` (`:138`) → `DecisionBackendError`. |
| R4 | MET | `providers/laya.ts:244-247` reports `servedModel` only for a non-empty `result.model`. |
| R5 | MET | `providers/laya.ts:196-202` construction guard, `:225-232` predict rejection → `DecisionBackendError` with cause. |
| R6 | MET | `tests/fixtures/laya-ts-v0.5.12-system-one.json` + `tests/providers/laya.test.ts` (mapping and the 1e-6 pass-through case). |
| R7 | MET | `packages/laya-mlx/**` deleted, no tsconfig path remains, `bun.lock` re-resolved, `laya-mlx-process-executor-only` removed (four rules remain). |
| R8 | MET | ai-decision manifest names no laya/mlx package; `packages/ai-decision/src/index.ts:23` exports the laya module. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — laya-local adapts a caller-supplied laya-ts agent through a structural predict port | MET | test | `providers/laya.ts:49,196`; `tests/providers/laya.test.ts` through `createDecisionMaker` and the recorded v0.5.12 fixture; `bun run spur-check` green |

#### SECUA

- **Security** — no new dependency and no subprocess: the caller's agent is the only predictor.
- **Error handling** — the agent guard fires before any call; a rejection keeps its `cause`; malformed
  answers never reach `validateAnswers` unclassified.
- **Concurrency** — the provider is stateless per ask; it never disposes an agent it does not own.
- **Usability** — one option (`agent`) and one honest failure (`DecisionConfigError(_, 'agent')`).

#### Architecture depth

The port keeps one shallow seam (`predict`) and reuses the mapping proven against the same field
names, so the deleted package's knowledge survives without its MLX stack. `laya-ts` shapes are
declared structurally, so the caller's real agent object satisfies them with no adapter.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P4 | The MLX cores and process bridge were not ported. | accepted (design: predictor seam is the caller's) |
| P4 | The registry `laya-local` built-in needs an injected agent; without one a catalog falls back to `no-backend`. | accepted; 0126 owns the final options model |
| P4 | The score mapping prefers the probability argmax over laya's reported expectation. | accepted (preserves pre-move semantics) |

No open P1–P3. Verification evidence: `bun run spur-check` clean (549 files, 14 typechecks, 3216 tests,
both rule presets, 60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T00:10:29.619Z todo → wip (system)
- 2026-12-03T00:11:14.699Z wip → testing (system)
- 2026-12-03T00:11:15.706Z testing → done (system)

