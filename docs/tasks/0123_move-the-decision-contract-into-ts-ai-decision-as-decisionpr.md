---
schema_version: 1
name: Move the decision contract into ts-ai-decision as DecisionProvider
status: todo
template: feature-impl
created_at: 2026-12-02T19:56:58.313Z
updated_at: "2026-12-02T20:29:16.396Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - ai-runner
  - breaking

estimate_hours: 10
---

## 0123. Move the decision contract into ts-ai-decision as DecisionProvider

### Background

Foundation slice. The neutral contract leaves ts-ai-runner so that ts-ai-decision becomes the single decision package. Every other O4 task builds on these imports.

Implements: R1 (ts-ai-decision exports the full DecisionMaker contract and ts-ai-runner exports none of it); R2 (DecisionProvider is the one seam every decision model implements, with a deprecated DecisionDriver alias); R6 (llm-agent turns any installed coding agent, including fm, into a sampled decision provider); R7 (fm-local keeps schema-constrained answers, pulled forward from 0125: see the corrections below).

Design: docs/design/ai-decision-consolidation.md (ADR-043/044/045).

Rubric: E6 D1 L2 C1 R2 = 12 → decompose (force: R=high, breaking public API).

**Refine corrections (2026-12-02)**

1. **Package cycle (blocking).** `packages/ai-decision/package.json` depends on `@gobing-ai/ts-decision-fm` (dependency) and `@gobing-ai/ts-laya-mlx` (optionalDependency), and `registry.ts:9` imports `createFmDriver` statically. Once the contract leaves ts-ai-runner, those two packages can only get it from ts-ai-decision. That is a cycle, and it trips `no-ai-decision-import-in-decision-fm` / `-laya-mlx` in `.spur/rules/typescript/decision-boundaries.yaml:119,131`. The original "repoint the retired packages at ts-ai-decision" step is therefore unsound. This task now cuts both back-edges:
   - the fm sources move (git mv) into `ai-decision/src/providers/fm/` and `packages/decision-fm` is retired here;
   - the laya-mlx bundled bridge is deleted from ai-decision.
2. **0124/0127 dependency.** clef/gemini/openai/laya-mlx have no reverse edge from ai-decision. They are repointed to `@gobing-ai/ts-ai-decision` until 0124/0127 delete them. The rules forbidding that import (`no-ai-decision-import-in-decision-{clef,gemini,openai}`, `-laya-mlx`) are superseded by ADR-043 and are deleted here.
3. **Missing exports.** The barrel must also carry:
   - `DecisionConnectionError`, `DecisionRequestError` and `DecisionMakerWithMeta`;
   - the sampled-driver helpers `buildEnumSchema`, `buildPrompt`, `formatDesc`, `entropyConfidence`, `estimateChoice`/`estimateScore`/`estimateNoul`, `requireEnumValue`, `EnumSchema`, `SampleSession`, `SampledDriverOptions` and `SampledDecisionDriver`.

   Rather than keep a hand list, re-export each contract module with `export *`, as `ai-runner/src/index.ts:6-10` does today.
4. **Removed selectors.** `resolveTypesafeDriver` is also removed (the R3 list omitted it). `registry.ts` imports `resolveApiKey`, which R3 deletes, so the `typesafe` built-in needs a local key lookup. This task gives it a minimal local env read (`getProcessEnv().TYPESAFE_API_KEY`). The full provider-options/env model lands in 0126.
5. **Default maker.** `createDecisionMaker()` with no options used to default to the typesafe backend. It now throws `DecisionConfigError('provider')`. This is a breaking change, recorded for 0127's CHANGELOG.
6. **DecisionMaker name field.** `DecisionMaker.driver` (`decision-maker.ts`) is kept as-is: hub/served-model code and downstream read it. Renaming it buys nothing and adds churn. It now carries `provider.name`.
7. **Tests.** The 9 test files in `ai-runner/tests/decision/` move. `backend-selection`, `driver-resolution-errors` and `typesafe-bridge` test removed selectors and are deleted, not moved. Also delete `ai-decision/tests/laya-optional.test.ts`.
8. **ai-runner references.** `ai-runner/tsconfig.json:5,9` keeps paths to ts-ai-decision/ts-decision-fm, and `ai-runner/tests/doctor-runner.test.ts` mentions decision-fm. Both must be cleaned.
9. **Rule exclude.** The exclude in `no-typesafe-sdk-import-outside-ai-decision` names `packages/ai-decision/src/typesafe-driver.ts` and must become `packages/ai-decision/src/providers/**`, because kev-local (0126) also uses the SDK through typesafe.ts. The laya rules at :40 and :52 are obsolete and are deleted. The fm rule `decision-fm-process-executor-only` is re-scoped to `packages/ai-decision/src/providers/fm/**`.
10. **No conflicts.** rule-engine imports only `AgentDetector` from ts-ai-runner, so it is unaffected. There is a single worktree and no wip tasks, so there is no concurrent-edit conflict.
11. **Script call sites missed by the original plan.**
    - `scripts/tests/release.test.ts:214-217` asserts that the real ai-decision manifest has `optionalDependencies['@gobing-ai/ts-laya-mlx']`. R7 removes that entry, so the assertion is deleted. Keep the synthetic `sortPackagesByDependencyOrder` fixture at :235-243: it builds fake manifests and does not read the tree.
    - `scripts/verify-rule-fixtures.ts:66-71 DECISION_BOUNDARY_RULES` maps `decision-clef` → a rule R9 deletes, and uses `decision-fm` as the stand-in package directory. The map becomes `{ 'ai-runner': 'no-ai-decision-import-in-ai-runner', 'rule-engine': 'no-typesafe-sdk-import-outside-ai-decision' }`. Move the fixture directories under `.spur/rules/fixtures/decision-boundaries/` to match and regenerate `scripts/rule-fixture-hashes.json`.

### Requirements

- [ ] R1. Move `types.ts`, `decision-maker.ts`, `errors.ts`, `validation.ts` and `sampled-driver.ts` from `packages/ai-runner/src/decision/` to `packages/ai-decision/src/contract/` (git mv). Export them from the ai-decision main barrel with `export * from './contract/<file>'`, so every symbol ai-runner exported today (including `DecisionConnectionError`, `DecisionRequestError`, `DecisionMakerWithMeta` and the sampled-driver helpers) resolves from ts-ai-decision.
- [ ] R2. Rename `DecisionDriver` → `DecisionProvider` (same shape). Keep `/** @deprecated Use DecisionProvider. */ export type DecisionDriver = DecisionProvider`.
- [ ] R3. `createDecisionMaker(options: { provider?: DecisionProvider; driver?: DecisionProvider })`: `provider` wins; `driver` is a deprecated synonym; neither → `DecisionConfigError` naming `provider`.
  - Remove `backend`, `env`, `apiKey`, `model`, `baseURL`, `timeoutMs`, `maxRetries`, `fetch` and the index signature from `DecisionMakerOptions`.
  - Delete `DecisionBackend`, `resolveApiKey`, `resolveTypesafeDriver`, `resolveLayaDriver` and `resolveFmDriver`.
  - `DecisionMaker.driver` keeps its name and value (`provider.name`).
- [ ] R4. git mv `typesafe-driver.ts` → `providers/typesafe.ts` (`createTypesafeProvider`, `TypesafeProviderOptions`) and `agent-driver.ts` → `providers/llm-agent.ts` (`createAgentProvider`, `AgentProviderOptions`). Keep `@deprecated` aliases `createTypesafeDriver`, `createAgentDriver`, `TypesafeDriverOptions` and `AgentDriverOptions`.
- [ ] R5. ts-ai-runner has no `src/decision/` directory, its barrel exports no decision symbol, and its `tsconfig.json` paths name neither ts-ai-decision nor ts-decision-fm.
- [ ] R6. git mv `packages/decision-fm/src/{driver,fm-process}.ts` (delete the alias-only `estimate.ts`/`schema.ts`) → `packages/ai-decision/src/providers/fm/`, with its tests → `packages/ai-decision/tests/providers/fm/` (keep `live.test.ts` env-gated as today).
  - Export `createFmProvider` (with deprecated `createFmDriver` alias) and `FmProviderOptions` (alias `FmDriverOptions`).
  - Remove `@gobing-ai/ts-decision-fm` from the ai-decision deps and delete `packages/decision-fm`: package dir, root/package tsconfig paths, bun.lock entry, rule fixtures and hashes.
- [ ] R7. Remove the laya-mlx bridge from ai-decision: `resolveBundledLayaDriver`, `LayaLocalDriverOptions`, the `optionalDependencies` entry and `tests/laya-optional.test.ts`. Until 0125 lands, the `laya-local` built-in factory throws `DecisionConfigError('laya-local agent')`, which the hub maps to `no-backend`.
- [ ] R8. Repoint `decision-clef`, `decision-gemini`, `decision-openai` and `laya-mlx` contract imports from `@gobing-ai/ts-ai-runner` to `@gobing-ai/ts-ai-decision` (dependency `workspace:*` + tsconfig paths). Keep their own tests green; they are deleted in 0124/0127.
- [ ] R9. Rules (`decision-boundaries.yaml`):
  - Delete `no-laya-driver-import-in-ai-runner`, `no-static-laya-driver-import-in-ai-decision`, `no-fm-driver-import-in-ai-runner`, `no-ai-decision-import-in-{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai}`.
  - Re-scope `decision-fm-process-executor-only` to `packages/ai-decision/src/providers/fm/**/*.ts`.
  - Change the typesafe-SDK exclude to `packages/ai-decision/src/providers/**`.
  - Keep `no-ai-decision-import-in-ai-runner` and the `no-*-dependency-in-ai-runner-manifest` rules.
  - Update the fixtures, `scripts/rule-fixture-hashes.json` and `scripts/verify-rule-fixtures.ts` `DECISION_BOUNDARY_RULES` to match (correction 11).
  - Delete the `ts-laya-mlx` optionalDependency assertion at `scripts/tests/release.test.ts:214-217`, and keep the synthetic dependency-order fixture.
- [ ] R10. hub, catalog, registry and params import the contract locally. Hub chain/shadow/fallback behaviour and registry memoisation are unchanged; the existing hub/registry tests pass unmodified apart from import paths.

### Acceptance Criteria

- [ ] AC1 — ts-ai-decision exports the full DecisionMaker contract and ts-ai-runner exports none of it
- [ ] AC2 — DecisionProvider is the one seam every decision model implements, with a deprecated DecisionDriver alias
- [ ] AC3 — llm-agent turns any installed coding agent, including fm, into a sampled decision provider
- [ ] AC4 — fm-local keeps schema-constrained answers from fm respond --schema

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-02T20:28:17.691Z

- **Q: Rename `DecisionMaker.driver` to `provider`?** No. The field is kept. Hub attempts and served-model reporting read it, and downstream code reads it too. The rename would be pure churn. (Refine 2026-12-02, --auto.)
- **Q: How should the ai-decision → decision-fm/laya-mlx cycle be broken?** Move the fm sources in this task and delete the laya-mlx bridge. The alternatives were rejected: a temporary cycle would trip the boundary rules and carry ESM TDZ risk, and duplicating the contract breaks `instanceof`. (Refine 2026-12-02, --auto.)
- **Q: Keep the fm alias names (`buildFmSchema`, `FM_INSTRUCTIONS`, `FmSchema`)?** No. They are dropped, per Robin's 2026-12-02 preference for fewer packages and no shims. The rename is recorded in the 0127 migration table.

### Design

**Chosen.** Physical move (git mv) plus rename, single main barrel, no subpaths. The hosted providers carry no vendor SDK, so subpaths buy nothing (ADR-043). Retired-package code moves; it is never copied.

**Rejected.**
- A re-export facade from ts-ai-runner: it keeps two owners, and ai-runner → ai-decision would create a cycle.
- Repointing decision-fm/laya-mlx at ts-ai-decision while ai-decision still depends on them: a package cycle that the boundary rules forbid.
- Duplicating the contract in both packages: `instanceof DecisionError` would break across copies, and the hub's `no-backend` mapping depends on it.

**Invariants.**
- ts-ai-decision → ts-ai-runner stays one-way and is used only by `providers/llm-agent.ts` (`AiRunner`, `AgentDetector`, `TIER1_PRIORITY`).
- The `DecisionProvider` shape is byte-identical to `DecisionDriver`.
- No module under `src/contract/` imports from `src/providers/`, `hub.ts` or `registry.ts`.
- Platform access goes through ts-runtime only (`ProcessExecutor` for fm, `getProcessEnv` for env).

**Frozen names.**

| Path | Exports |
|---|---|
| `src/contract/types.ts` | `DecisionProvider`, `DecisionDriver` (deprecated alias), all question/answer types, `q` |
| `src/contract/decision-maker.ts` | `DecisionMaker`, `DecisionMakerWithMeta`, `DecisionMakerOptions`, `createDecisionMaker` |
| `src/contract/errors.ts` | unchanged taxonomy |
| `src/contract/validation.ts` | `validateQuestions`, `validateAnswers` |
| `src/contract/sampled-driver.ts` | unchanged names |
| `src/providers/typesafe.ts` | `createTypesafeProvider`, `TypesafeProviderOptions` |
| `src/providers/llm-agent.ts` | `createAgentProvider`, `AgentProviderOptions` |
| `src/providers/fm/{driver,fm-process}.ts` | `createFmProvider`, `FmProviderOptions`, `FmDecisionProvider`, `FmGuardrails` |

Name clashes (resolved): `decision-fm/src/estimate.ts` and `schema.ts` are pure re-exports of the ai-runner sampled-driver core (`estimate.ts:7`, `schema.ts:7-14`), so they are deleted, not moved. Their aliases `buildFmSchema`/`FM_INSTRUCTIONS`/`FmSchema` are dropped: use `buildEnumSchema`/`DECISION_INSTRUCTIONS`/`EnumSchema`, recorded for 0127's migration table. `fm-process.ts:222 requireEnumValue` shadows `sampled-driver.ts:261`; it stays module-internal. From fm the barrel exports only `createFmProvider`, `createFmDriver` (deprecated), `FmProviderOptions`/`FmDriverOptions` (deprecated), `FmDecisionProvider` (renamed from `FmDecisionDriver`, deprecated alias kept) and `FmGuardrails`. `parseFmRespond`/`respondArgv`/`runFmRespond`/`probeFmAvailability`/`countPromptTokens`/`availableArgv`/`countTokensArgv` become internal; tests import them by relative path.

**Signatures.**

```ts
interface DecisionProvider { readonly name: string; ask(req): Promise<Record<string, Answer>>; askWithMeta?(req): Promise<DecisionAnswersMeta>; dispose?(): void }
interface DecisionMakerOptions { provider?: DecisionProvider; /** @deprecated */ driver?: DecisionProvider }
function createDecisionMaker(options: DecisionMakerOptions): DecisionMaker // throws DecisionConfigError when neither is set
```

**Registry interim (until 0126).**
- `typesafe` → `createTypesafeProvider({ apiKey: makerOptions.apiKey ?? getProcessEnv().TYPESAFE_API_KEY, … })`, throwing `DecisionAuthError` when the key is missing (preserves today's behaviour).
- `fm-local` → local `createFmProvider`.
- `laya-local` → throws `DecisionConfigError`.
- `llm-agent` → `createAgentProvider`.

`BuiltinMakerOptions.makerOptions` keeps only the transport fields the typesafe built-in reads (`apiKey`, `baseURL`, `timeoutMs`, `maxRetries`, `fetch`), typed explicitly rather than via `Omit<DecisionMakerOptions>`.

**Anti-patterns.**
- No `export { … }` hand lists for the contract.
- No `src/decision/` stub left in ai-runner.
- No `biome-ignore` to silence duplicate exports.
- Do not edit `.github/workflows/`.

**Handoffs.**
- 0124 consumes `contract/*` and deletes the clef/gemini/openai packages that R8 repointed.
- 0125 replaces the interim `laya-local` factory and hardens fm-local schema parity.
- 0126 replaces the interim registry options.
- 0127 deletes laya-mlx and sweeps the docs and CHANGELOG.

**Budget.** About 25 files moved or edited, with no new runtime dependency.

### Plan

1. **Contract move.** git mv the five `ai-runner/src/decision/*.ts` → `ai-decision/src/contract/` and fix relative imports. Replace `ai-runner/src/index.ts:6-10` with nothing, and add `export *` lines to the ai-decision barrel. Test intent: the moved `decision-maker`/`types`/`validation`/`errors`/`sampled-driver`/`ask-with-meta` tests pass from `ai-decision/tests/contract/`.
2. **Seam rename.** Rename the seam to `DecisionProvider` with the deprecated alias, and add `provider` to `createDecisionMaker`. Test intent: a custom `{name, ask}` passed as `provider` answers and validates; `driver` still works; `provider` wins when both are given; neither throws `DecisionConfigError`.
3. **Delete selectors.** Delete the backend selectors and their tests (`backend-selection`, `driver-resolution-errors`, `typesafe-bridge`). Test intent: a type-level check that `createDecisionMaker({ backend: 'typesafe' })` no longer compiles (`// @ts-expect-error` in a test).
4. **Provider renames.** git mv the typesafe/agent drivers → `providers/` with the deprecated aliases. Test intent: the existing typesafe/agent tests are renamed and pass; one assertion that `createTypesafeDriver === createTypesafeProvider`.
5. **fm move.** git mv decision-fm src/tests → `ai-decision/{src,tests}/providers/fm/`, delete the alias-only estimate/schema modules (Design), export `createFmProvider`, and delete `packages/decision-fm` with its tsconfig paths, bun.lock entry (via `bun install`), rule fixtures and hashes. Test intent: fm `driver`/`fm-process`/`schema`/`estimate`/`parity` tests pass in place; the parity fixture shows answers identical to before the move.
6. **laya bridge.** Remove the laya-mlx bridge and set the interim `laya-local` factory. Test intent: `registry.resolve('laya-local')` rejects with `DecisionConfigError`; a hub chain `['laya-local','llm-agent']` records `no-backend` and advances.
7. **Repoint packages.** Repoint the clef/gemini/openai/laya-mlx imports + deps + paths. Test intent: their existing suites pass unchanged.
8. **Rules.** Apply the R9 rule edits, update the fixtures, and run `bun scripts/verify-rule-fixtures.ts`.
9. **Gate.** `bun run spur-check` and `bun run build`, then `git status` to confirm only intentional changes.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
