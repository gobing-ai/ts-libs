---
name: Decision contract and providers consolidated into ts-ai-decision
status: built
updated_at: 2026-12-02
adr: ADR-043, ADR-044, ADR-045
feature: O4
---

# Decision Contract and Providers Consolidated into `ts-ai-decision`

(built 2026-12-02 — ADR-043/ADR-044/ADR-045.) Feature O4. Target release: lockstep `0.9.0`
(breaking).

## Package graph after consolidation

```
ts-ai-decision ──► ts-ai-runner   (llm-agent only: AiRunner, AgentDetector, TIER1_PRIORITY)
               ──► ts-infra       (APIClient for clef / gemini / openai)
               ──► ts-runtime     (ProcessExecutor for fm-local, FileSystem, env)
               ──► @typesafe-ai/sdk 0.7.0 (typesafe + kev-local)
               ──► zod
```

Removed from the workspace: `packages/decision-fm`, `packages/laya-mlx`, `packages/decision-clef`,
`packages/decision-gemini`, `packages/decision-openai`. Removed dependencies: `@johnhenry/laya`, the
MLX native stack, the `optionalDependencies` entry and `os` gate of ADR-041. `ts-ai-runner` keeps no
`src/decision/` directory and exports no decision symbol.

## Source layout (`packages/ai-decision/src`)

| Path | Content | Origin |
|------|---------|--------|
| `contract/types.ts` | `Json`, `DecisionState`, `Desc`, questions, answers, `q`, `DecisionProvider`, `DecisionAnswersMeta` | `ai-runner/src/decision/types.ts` |
| `contract/decision-maker.ts` | `DecisionMaker`, `createDecisionMaker` | `ai-runner/src/decision/decision-maker.ts` minus backend selectors |
| `contract/errors.ts` | `DecisionError` taxonomy | `ai-runner/src/decision/errors.ts` |
| `contract/validation.ts` | `validateQuestions`, `validateAnswers` | `ai-runner/src/decision/validation.ts` |
| `contract/sampled-driver.ts` | `createSampledDriver`, `declaredOptions`, `extractJsonAnswer`, `DECISION_INSTRUCTIONS` | `ai-runner/src/decision/sampled-driver.ts` |
| `providers/typesafe.ts` | `createTypesafeProvider` | `typesafe-driver.ts` (renamed) |
| `providers/kev.ts` | `createKevProvider` | new (ADR-045) |
| `providers/llm-agent.ts` | `createAgentProvider` | `agent-driver.ts` (renamed) |
| `providers/fm/driver.ts`, `providers/fm/fm-process.ts` | `createFmProvider` | `decision-fm/src/{driver,fm-process}.ts` (git mv in 0123; alias modules `estimate.ts`/`schema.ts` dropped) |
| `providers/laya.ts` | `createLayaProvider`, `LayaPredictor` | new (ADR-044), replaces `laya-mlx` |
| `providers/clef.ts` | `createClefProvider` | `decision-clef/src/driver.ts` |
| `providers/gemini.ts` | `createGeminiProvider` | `decision-gemini/src/driver.ts` |
| `providers/openai.ts` | `createOpenAIProvider` | `decision-openai/src/driver.ts` |
| `hub.ts`, `catalog.ts`, `registry.ts`, `params.ts`, `schema.ts` | unchanged roles; import the contract locally | existing |

Single main barrel export. No per-provider subpaths: every provider's transitive dependencies are
already dependencies of the package.

## Contract shapes

```typescript
/** The seam every decision model implements (renamed from DecisionDriver; shape unchanged). */
export interface DecisionProvider {
    readonly name: string;
    ask(req: { state: DecisionState; questions: Record<string, Question>; model?: string }): Promise<Record<string, Answer>>;
    askWithMeta?(req: { state: DecisionState; questions: Record<string, Question>; model?: string }): Promise<DecisionAnswersMeta>;
    dispose?(): void;
}
/** @deprecated Use DecisionProvider. Removed in the next minor after 0.9.0. */
export type DecisionDriver = DecisionProvider;

export interface DecisionMakerOptions {
    provider?: DecisionProvider;
    /** @deprecated Synonym of `provider`; `provider` wins when both are given. */
    driver?: DecisionProvider;
}
/** Throws DecisionConfigError('provider') when neither provider nor driver is given. */
export function createDecisionMaker(options: DecisionMakerOptions): DecisionMaker;
```

Removed from `DecisionMakerOptions`: `backend`, `env`, `apiKey`, `model`, `baseURL`, `timeoutMs`,
`maxRetries`, `fetch` and the index signature. They only served the `typesafe`/`laya-local`/`fm-local`
selectors; each provider factory now takes its own options. Also removed: `DecisionBackend`,
`resolveApiKey`, `resolveLayaDriver`, `resolveFmDriver`, `resolveBundledLayaDriver`.

Deprecated aliases kept for one release, only for symbols `ts-ai-decision` already exports:
`createTypesafeDriver` → `createTypesafeProvider`, `createAgentDriver` → `createAgentProvider`, and the
matching `*DriverOptions`/`*DriverConfig` types.

## Provider factories

| Built-in name | Factory | Options (all also accept `fetch`/`timeoutMs` where HTTP) | Model(s) |
|---|---|---|---|
| `typesafe` | `createTypesafeProvider` | `apiKey`, `baseURL?`, `model?` | SDK default (Jev) |
| `kev-local` | `createKevProvider` | `baseURL = 'http://127.0.0.1:8008'`, `model = 'kev-latest'`, `apiKey = 'local'` | any Kev served by `kev.serve` |
| `llm-agent` | `createAgentProvider` | unchanged `AgentDriverOptions` (`agent?`, `samples?`, runner/detector ports) | the agent's |
| `fm-local` | `createFmProvider` | unchanged `FmDriverOptions` | Apple system model |
| `laya-local` | `createLayaProvider` | `agent: LayaPredictor`, or `modelDir` + optional `device`/`loadAgent`/`fileSystem` (ADR-044 amendment, 2026-12-03); loaded lazily, memoised, disposed with the provider; no `model` (laya-ts `PredictOptions` has none); served model read from `result.model` | caller-loaded laya-ts agent, or the vendored laya-ts over an exported ONNX directory |
| `clef` | `createClefProvider` | `accountId`, `apiToken`, `model = 'clef-flash'` | `clef`, `clef-flash`, `clef-omni` |
| `gemini` | `createGeminiProvider` | `apiKey`, `baseURL?`, `model = 'gemini-decision-1'` | `gemini-decision-1`, `gemini-decision-2` |
| `openai` | `createOpenAIProvider` | `apiKey`, `baseURL?`, `model = 'gpt-6-luna'` | `gpt-6-luna` |

`kev-local` is `createTypesafeProvider({ apiKey, baseURL, model })` under its own `name: 'kev-local'`.
Connection refusal surfaces as `DecisionConnectionError`, which the hub classifies as `no-backend` (0126 adds that branch; before it, the hub reported `error`). It does not spawn the
Kev server (follow-up feature O5).

```typescript
/** Structural port over a laya-ts Agent or Router (laya v0.5.12 `predict`). No laya-ts import. */
export interface LayaPredictor {
    predict(
        state: string | Record<string, unknown> | unknown[],
        questions: Record<string, LayaQuestionDef>,
    ): Promise<LayaSystemOneResult>;
}
```

`LayaQuestionDef`/`LayaSystemOneResult` are local structural copies of laya-ts `QuestionDef` and
`SystemOneResult` (`{ model, answers: Record<string, SystemAnswer>, usage }`, `SystemAnswer` discriminated on `type`: choice → `choice`/`probabilities`/`confidence`; score → `score`/`legend`/`probabilities`/`confidence`; noul → `noul`/`confidence`; laya-ts `src/agent.ts:46-115`). The mapping is pinned by a
fixture recorded from laya-ts v0.5.12. Probabilities pass through unchanged. Laya's `confidence` maps
to `ChoiceAnswer.confidence`/`ScoreAnswer.confidence`, and noul keeps only `probability` (types.ts
contract).

### Registry built-ins

`new DecisionMakerRegistry()` pre-registers, lazily (a factory runs on first `resolve`), the eight
names above in this order: `typesafe`, `kev-local`, `llm-agent`, `fm-local`, `laya-local`, `clef`, `gemini`,
`openai`. `BuiltinMakerOptions` becomes `{ providerOptions?: BuiltinProviderOptions; env? }`: `providerOptions` is
typed per built-in name, and `driverOptions`/`makerOptions` are removed (hard removal, 0.9.0). Credentials come from `providerOptions[name]` first,
then from env:

| Built-in | Env fallback |
|---|---|
| `typesafe` | `TYPESAFE_API_KEY` |
| `clef` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `gemini` | `GEMINI_API_KEY` |
| `openai` | `OPENAI_API_KEY` |
| `kev-local` | `KEV_BASE_URL` (optional) |

Env is the injected `env` option, defaulting to `getProcessEnv()` from `ts-runtime`, read at resolve time, never at construction. A
missing credential or a missing `laya-local` `agent` throws `DecisionConfigError`, which the hub maps
to `reason: 'no-backend'` (ADR-040 chain advance).

## Upstream versions checked (2026-12-02)

| Provider | Version used | Evidence |
|---|---|---|
| TypeSafe SDK | `@typesafe-ai/sdk` 0.7.0 (latest on npm) | `npm view @typesafe-ai/sdk version` |
| Kev | Kev 1.0, `jaredpalmer/kev-0.8b` rev `9a45d25e` | HF model card |
| Gemini | `gemini-decision-1` (default) and `gemini-decision-2` (opt-in, 2026-12-15); Decision 2 widens `noul` to [0, 1] and makes `score` confidence spread-aware, so thresholds need recalibration | Google blog 2026-11-11 / 2026-12-15; https://aistudio.google.com/docs/decisions-api |
| OpenAI | `gpt-6-luna` (only Decisions model) | OpenAI Decisions API docs/coverage |
| Clef | `clef`, `clef-flash`, `clef-omni` (new) | Cloudflare Workers AI model page: id `@cf/cloudflare/clef-omni` (verified 2026-12-02) |
| laya | laya-ts at laya v0.5.12; not published to npm; HF repo ships no ONNX bundle | GitHub releases, `npm view laya-ts` 404 |

## Migration (CHANGELOG 0.9.0)

| Old import | New import |
|---|---|
| `DecisionMaker`, `createDecisionMaker`, `q`, types, errors, validators from `@gobing-ai/ts-ai-runner` | same names from `@gobing-ai/ts-ai-decision` |
| `DecisionDriver` | `DecisionProvider` |
| `createDecisionMaker({ backend: 'typesafe' })` | `createDecisionMaker({ provider: createTypesafeProvider({ apiKey }) })` |
| `createFmDriver` from `@gobing-ai/ts-decision-fm` | `createFmProvider` from `@gobing-ai/ts-ai-decision` |
| `createLayaDriver` from `@gobing-ai/ts-laya-mlx` | `createLayaProvider({ agent: await Agent.load(dir) })` (laya-ts) |
| `createClefDriver` from `@gobing-ai/ts-decision-clef` | `createClefProvider` |
| `createGeminiDecisionDriver` from `@gobing-ai/ts-decision-gemini` | `createGeminiProvider` |
| `createOpenAIDecisionDriver` from `@gobing-ai/ts-decision-openai` | `createOpenAIProvider` |
