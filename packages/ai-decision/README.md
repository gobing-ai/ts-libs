# @gobing-ai/ts-ai-decision

The **whole decision plane** in ts-libs (ADR-043/ADR-044/ADR-045): the neutral
`DecisionProvider`/`DecisionMaker` contract, eight embedded providers, the **`DecisionMakerRegistry`**
that names them, and the fallback-guaranteed **`DecisionHub`** that serves declarative YAML catalogs.
Applications depend on this package alone; `@gobing-ai/ts-ai-runner` exports no decision symbol.

`loadDecisionCatalog` and `parseDecisionCatalog` accept `CatalogLoadOptions.resolve`
(`(specifier, from) => string`) alongside `fileSystem.readFile` for embedded package schemas.
The resolver follows ts-runtime's package-manifest contract. JSON-schema and semantic validation
remain enabled; omit both options to use normal filesystem/package resolution.

A catalog declares named, static decision points whose shape follows TypeSafe AI's Jev question
spec (`type` / `instructions` / `criteria`), with a required `fallback`, so every decision always
has a concrete answer no matter which backend is configured or available.

## The decision family at a glance

| Layer | Module | Owns |
|-------|--------|------|
| Contract | `src/contract/` | Neutral `Question`/`Answer` types, `DecisionProvider` (`DecisionDriver` is its deprecated alias), `createDecisionMaker`, the `Decision*Error` taxonomy, `validateQuestions`/`validateAnswers`, and the sampler core |
| Providers | `src/providers/` | `typesafe`, `kev-local`, `llm-agent`, `fm-local`, `laya-local`, `clef`, `gemini`, `openai` — one `DecisionProvider` each |
| Registry + hub | `src/registry.ts`, `src/hub.ts` | `DecisionMakerRegistry`, `DecisionHub`, `createDecisionHub`, catalog schema + loader, parameter rendering |

Dependencies run one way: `ts-ai-runner` supplies only the coding-agent seam `llm-agent` samples
through, `ts-infra` the hosted REST transport, `ts-runtime` env/paths/process execution.

### Decision makers

`BUILTIN_MAKER_NAMES` is the registration order and the `names()` order.

| Maker name | Backend | Options (`providerOptions.<name>`) | Env fallback | Needs | Probabilities |
|------------|---------|-----------------------------------|--------------|-------|---------------|
| `typesafe` | TypeSafe Jev (hosted), `@typesafe-ai/sdk` 0.7.0 | `Partial<TypesafeProviderOptions>` | `TYPESAFE_API_KEY` | a key (blank or header-unsafe → local `DecisionConfigError`, nothing sent) | from the API |
| `kev-local` | TypeSafe wire against a caller-run Kev server (ADR-045/046) | `KevProviderOptions` | `KEV_BASE_URL` | a reachable Kev server | from the server |
| `llm-agent` | Any installed coding agent / model (ADR-038) | `AgentProviderOptions` | — | an installed agent CLI | k-sample frequencies |
| `fm-local` | Apple Foundation Models via `fm` (ADR-029/030) | `FmProviderOptions` | — | macOS 27 on Apple silicon, `fm` CLI | k-sample frequencies |
| `laya-local` | Vendored laya-ts over a caller-loaded agent or an exported ONNX directory (ADR-044) | `LayaProviderOptions` (`{ agent }` or `{ modelDir, device?, loadAgent? }`) | `LAYA_MODEL_DIR` (model directory) | a loaded agent, or a model directory + the optional `onnxruntime-node` peer | from the local model |
| `clef` | Cloudflare Workers AI Clef, `clef`/`clef-flash`/`clef-omni` (ADR-037/043) | `Partial<ClefProviderOptions>` | `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` | account + token | from the API |
| `gemini` | Gemini Decision 1 / Decision 2 (ADR-042/043) | `Partial<GeminiProviderOptions>` | `GEMINI_API_KEY` | a key | from the API |
| `openai` | GPT-6 Luna (ADR-042/043) | `Partial<OpenAIProviderOptions>` | `OPENAI_API_KEY` | a key | from the API |

Built-ins are registered lazily: naming, listing and describing makers never constructs a provider
and never reads the env, so a host without a backend's prerequisites only notices when a decision
routes to it — and then gets the declared fallback (`reason: 'no-backend'`), not an exception. The
env is read inside the factory: `new DecisionMakerRegistry({ builtins: { env, providerOptions } })`,
where `providerOptions` wins over `env` and `env` defaults to `getProcessEnv()`.

### kev-local

Kev 1.0 speaks the TypeSafe System One wire unchanged, so `kev-local` is that provider pointed at a
server you run — or, opt-in, at one this library owns. Kev requests use uncompressed JSON,
including large request bodies.

```bash
# run it yourself (the default assumption; the production shape is launchd/systemd)
uv run --extra serve python -m kev.serve    # http://127.0.0.1:8008, model kev-latest
```

```ts
// or let the registry own the process for the lifetime of the maker (ADR-046, opt-in)
const registry = new DecisionMakerRegistry({
    builtins: {
        providerOptions: {
            'kev-local': {
                autoStart: {
                    kevDir: '/path/to/kev-0.8b',   // a checkout holding pyproject.toml
                    run: 'jaredpalmer/kev-0.8b',   // also passed as --fallback
                    port: 8008,
                },
            },
        },
    },
});
const maker = await registry.resolve('kev-local'); // starts the server on first resolve
await maker.dispose?.();                            // stops it (SIGTERM, then SIGKILL)
```

| Topic | Behaviour |
| --- | --- |
| Defaults | `baseURL = http://127.0.0.1:8008`, `model = kev-latest`, `apiKey = 'local'`; a per-call `model` still wins, and `KEV_BASE_URL` overrides the URL when no explicit option is given |
| First start | `uv run --extra serve` syncs the environment and Kev downloads its checkpoint on first use, which can take minutes: `readyTimeoutMs` defaults to 600 s. Pre-sync with `uv sync --extra serve` if you want the first ask to be fast |
| `uvPath` | Defaults to `uv`; set it when the service PATH (launchd/systemd) does not include `~/.local/bin` |
| Already running | A server that answers `GET /v1/models` is reused: nothing is spawned, `pid` is `null`, `dispose` is a no-op |
| Shutdown | `maker.dispose()` awaits the full stop (SIGTERM, then SIGKILL after `killGraceMs`). SIGKILL reaches only the `uv` pid, so a python grandchild can outlive a server that ignores SIGTERM — the known ceiling; a process-group option on `runStreaming` is the upgrade |
| Failure | A refused connection is a `DecisionConnectionError`, which the hub reports as `reason: 'no-backend'`, so a chain such as `[kev-local, llm-agent]` advances |
| Supervision | `autoStart.onSpawn({ pid, exited })` fires once, synchronously, right after the spawn and **before** readiness, so a consumer's own supervisor can record or reap the child instead of waiting up to `readyTimeoutMs`. Never called for a reused server, and an error it throws cannot break startup |
| Production | Prefer a caller-managed server (launchd/systemd) and leave `autoStart` unset: the library then never spawns or probes and owns no process. A supervisor that wants the pid can use `onSpawn` with `autoStart`, or skip `autoStart` entirely (ADR-045 mode) |

### laya-local

`laya-ts` is not on npm, so its source is vendored (v0.5.12, Apache-2.0 — see
`src/vendor/laya-ts/PROVENANCE.md`) and nothing extra is installed. A decision can load the agent
from an exported ONNX directory, or accept one you already hold.

```ts
import { DecisionMakerRegistry } from '@gobing-ai/ts-ai-decision';

// 1. The built-in loads the agent itself on the first ask. `LAYA_MODEL_DIR` works too.
const registry = new DecisionMakerRegistry({
    builtins: { providerOptions: { 'laya-local': { modelDir: '/models/laya', device: 'cpu' } } },
});
const maker = await registry.resolve('laya-local');

// 2. Or load the agent yourself and pass it in.
import { createDecisionMaker, createLayaProvider } from '@gobing-ai/ts-ai-decision';
const decisions = createDecisionMaker({ provider: createLayaProvider({ agent }) });
```

The provider is a structural port: a question is mapped to laya's `{ type, instructions, criteria }`
and its `SystemOneResult` answers are mapped back, with `result.model` reported as `servedModel`.
There is no `model` option (the checkpoint fixes it) and no process bridge.

| Concern | Behaviour |
|---|---|
| Model directory | Must hold `rl_agent_config.json`, `encoder.onnx`, `head.onnx`, and `tokenizer.json` or `tokenizer/tokenizer.json`. A missing file is a `DecisionConfigError` at resolve, before any ask |
| Resolution order | `{ agent }`, then `providerOptions['laya-local'].modelDir`, then `LAYA_MODEL_DIR`; none set is a `DecisionConfigError` naming `LAYA_MODEL_DIR` |
| Loading | Lazy on the first ask, memoised (concurrent first asks share one load), and retried on the next ask after a failure. `device` defaults to `'cpu'`; CUDA is opt-in |
| Runtime | `onnxruntime-node` is an **optional peer**, imported only when a model directory is loaded. Absent, the first ask rejects with `DecisionConfigError` naming it. A consumer bundle inlines the vendored laya-ts (static `#laya-ts` import) but not this native peer: install it next to the bundle |
| Disposal | `provider.dispose()` (and `registry.dispose('laya-local')`) drops the agent it loaded — or is still loading — and calls its `dispose()` when it has one; a load that settles after `dispose` is never adopted. An agent you passed in is never disposed |
| Failure class | Every load failure is a `DecisionConfigError`, which the hub reports as `reason: 'no-backend'`, so a chain advances |

Exporting the ONNX bundle is a one-time operator step upstream
(`laya-ts/scripts/export_onnx.py` → `encoder.onnx`, `head.onnx`, `tokenizer.json`,
`rl_agent_config.json`); this package neither exports nor downloads models.

## Quick start

```ts
import { createDecisionHub } from '@gobing-ai/ts-ai-decision';

const hub = await createDecisionHub({ catalogs: ['decisions/support.yaml'] });

const r = await hub.decide('category', { instructions: ticketText, channel: 'chat' });
// { id, type, value, confidence, source, reason, maker, durationMs }
```

`createDecisionHub` composes registry + catalogs in one call and never returns a partially built
hub. See `examples/decisions.yaml` for a complete catalog.

## Catalog format

```yaml
# decisions/support.yaml
$schema: "@gobing-ai/ts-ai-decision/schemas/decision-catalog.schema.json"
version: 1
decisions:
  category:
    type: choice
    instructions: "Classify this ${params.channel} ticket: ${params.instructions}"
    parameters:
      channel: { type: enum, values: [email, chat], default: email }
    criteria:
      bug_report: Something is broken or producing errors
      billing: Charges, invoices, refunds, subscriptions
    fallback: billing
```

```ts
import { buildState, loadDecisionCatalog, renderQuestion, resolveDecisionInput } from '@gobing-ai/ts-ai-decision';

const catalog = await loadDecisionCatalog('decisions/support.yaml');
const decision = catalog.decisions.category;

const params = resolveDecisionInput(decision, { instructions: ticketText, channel: 'chat' });
const question = renderQuestion(decision, params); // rendered Jev question
const state = buildState(decision, params);        // declared params minus nulls, plus caller text as `input`
```

Loading is YAML-only (`.yaml` / `.yml`) and reuses ts-runtime's `parseStructuredConfig`, so the
`$schema` header is honoured when present and no YAML dependency is added here. Inconsistent
catalogs (fallback outside the answer vocabulary, `${...}` refs to undeclared params or other
namespaces, a declared reserved `instructions` parameter, mismatched defaults) throw
`DecisionCatalogError { source, decisionId?, field? }`; input-contract violations throw
`DecisionInputError { decisionId, param }`.

The reserved `instructions` parameter carries caller text to the model: every decision
implicitly has one (type `string`, default `""`), and it cannot be declared under `parameters`.
For every type the text is evidence, sent as `state.input` (so `input` is reserved too), and the
question is the authored `instructions`, else the `description`. A template that embeds
`${params.instructions}` keeps the text in the question instead; with neither key, the text is the
question. Every string leaf of `instructions` and of the criteria descriptions is substituted
once per `decide`; criteria labels, `fallback`, `maker` and `model` are never templated, so the
answer vocabulary stays static. `${env.*}` and any other namespace are rejected at load.

## DecisionHub

```ts
import { DecisionHub } from '@gobing-ai/ts-ai-decision';

const hub = new DecisionHub();                 // registry with the built-ins, defaultMaker 'typesafe'
await hub.loadFile('decisions/support.yaml');  // or hub.load(loadedCatalog)

hub.list();                                    // [{ id, type, description, source }] — pure discovery
hub.describe('category');                      // parameters (incl. instructions), criteria, fallback,
                                               // effective minConfidence, maker and model
const r = await hub.decide('category', { instructions: ticketText }, { maker: 'fm-local' });
// r.servedModel is populated when the answering maker exposes askWithMeta and the model was accepted
```

`load` is all-or-nothing per catalog: a duplicate decision id across catalogs, or a `maker`
name (decision or `defaults.maker`) that is not registered, throws `DecisionCatalogError` and
registers nothing from the offending catalog.

### Maker chains

`maker` accepts a name or a non-empty ordered list — the first maker that does not fail as a
backend answers, which is how "local first, hosted when the local backend is unavailable" is spelled:

```yaml
decisions:
  triage:
    maker: [fm-local, typesafe]   # ask fm-local, advance to typesafe only if it fails
```

The chain advances only on backend failure (`no-backend`, `timeout`, `error`). A `low-confidence`
answer is an answer: it is returned from the maker that produced it and later makers stay
unresolved, so their lazy factories never run. When every maker fails, the result is the declared
fallback carrying the last failure's `reason`, `maker` and `error`, plus `attempts` — one
`{ maker, reason, durationMs, error? }` per maker tried, present only when more than one ran.
`describe` reports the effective chain as `makers`, with `maker` still the first name; a
single-name decision's result carries no `attempts`, so nothing changes for existing catalogs.

### Shadow makers

`shadow` names a second maker to ask **beside** the primary on live traffic — the same rendered
request, started at the same time — so a candidate can be evaluated without risking the decision:

```yaml
decisions:
  triage:
    maker: typesafe
    shadow: fm-local        # asked on every call, reported, never served
```

Every served field (`value`, `source`, `reason`, `maker`, `confidence`, `error`, `attempts`) still
comes from the primary chain; the shadow's own outcome rides beside it as `result.shadow` — its
`maker`, the `value` it actually produced (absent when it fell back), `confidence`, `reason`,
`durationMs` and `error?`. A failing or unregistered-at-call shadow never rejects `decide`.

**Cost:** a shadow doubles the backend calls for that decision and the call's latency becomes the
slower of the two, so it is a per-decision or per-call decision, not a catalog default (there is no
`defaults.shadow`). Pass `shadow` per call to sample rather than shadow every request. `list` and `describe` never construct a maker or
driver.

The hub picks a maker purely by name — per-call `options.maker` → the decision's `maker` → the
catalog's `defaults.maker` → the hub's `defaultMaker` (default `typesafe`). Catalog names are
checked at `load`; a misspelled per-call name fails loudly instead of falling back.

### The fallback contract

`decide` never rejects for backend outcomes — only caller mistakes throw (`UnknownDecisionError`
for an unknown id, `DecisionInputError` for input breaking the parameter contract,
`UnknownDecisionMakerError` for an unregistered, empty or repeating per-call maker chain or an
unregistered per-call shadow; the constructor throws for an unregistered `defaultMaker`). Every
throw happens before any backend call.

Exactly one Jev question keyed by the decision id goes through
`maker.ask({ state, questions, model })` — once per maker a chain tries, plus once for a shadow;
`model` resolves decision → catalog default → omitted.
Backend outcomes map to the declared fallback with `source: 'default'`:

| Outcome | `reason` |
|---------|----------|
| Maker construction failed (factory throw, missing config) | `no-backend` |
| `DecisionTimeoutError` | `timeout` |
| Any other backend failure or an invalid answer | `error` |
| Confidence below the effective floor (`decision → defaults → 0.7`) | `low-confidence` |
| A confident answer | `accepted` (`source: 'model'`) |

Values: choice returns a string label, score the (possibly fractional) expected score, and noul
`p >= 0.5` with `probability` and confidence `max(p, 1 - p)`. Every result names the selected
`maker`. Every failure reason (`no-backend`, `timeout`, `error`) also carries the caught cause as
`error: { name, message }`, with the message truncated to 500 characters — persist it verbatim
(Spur writes it to `decision_logs.error`); accepted and `low-confidence` results never carry one.

Confidence is only as graded as the maker. Probability-native makers (`typesafe`, `laya-local`,
`clef`) return a model distribution; **sampled** makers (`fm-local`, `llm-agent`)
return entropy over k sample frequencies, so with k ≤ 5 any disagreement lands far below a 0.7
floor (two options: 2-of-3 → 0.08, 4-of-5 → 0.28). For a sampled maker, `accepted` effectively
means "all samples agreed", and a constant answer at confidence 1.0 is unanimity, not calibration.
Choose a probability-native maker where the floor must discriminate.

## Maker registry

`DecisionMakerRegistry` maps plain names to `DecisionMaker`s — the built-ins above plus anything
consumers register:

```ts
import { createDecisionMaker, createClefProvider, DecisionMakerRegistry } from '@gobing-ai/ts-ai-decision';

const registry = new DecisionMakerRegistry({
    builtins: { providerOptions: { clef: { accountId, apiToken } } }, // or builtins: false to start empty
});
registry.register('clef-eu', () =>
    createDecisionMaker({ provider: createClefProvider({ accountId, apiToken, model: 'clef-omni' }) }),
);

registry.has('fm-local');                          // true — nothing was constructed yet
const maker = await registry.resolve('fm-local');  // factory runs here, once, and is memoised
registry.names();                                  // BUILTIN_MAKER_NAMES order, then 'clef-eu'
```

Registering builds nothing; the first `resolve` runs a factory and memoises the maker, and a
factory that throws is not memoised, so a later `resolve` retries. Invalid or duplicate names
throw `DecisionRegistryError`; unknown names throw `UnknownDecisionMakerError { name }`; factory
errors propagate unchanged. Pass `builtins: { providerOptions, env }` to tune the built-ins: one
typed options bag per name plus an injectable env (see the table above).

### Configuring `llm-agent`

`llm-agent` turns any installed coding agent or model into a decision model. It samples the agent
`k` times per ask, enum-checks every sample against the question's declared options, and reports
empirical sample frequencies — the agent is never asked for a confidence (ADR-030).

```ts
import { createAgentProvider, createDecisionMaker, DecisionMakerRegistry } from '@gobing-ai/ts-ai-decision';

const registry = new DecisionMakerRegistry({
    builtins: {
        providerOptions: { 'llm-agent': { agent: 'claude', model: 'haiku', samples: 3 } },
    },
});
// Extra instances under their own names, e.g. a cheap second opinion:
registry.register('llm-haiku', () =>
    createDecisionMaker({ provider: createAgentProvider({ agent: 'claude', model: 'haiku' }) }),
);
```

| Option | Default | Meaning |
|--------|---------|---------|
| `agent` | first installed agent in `TIER1_PRIORITY` | Agent to sample. A configured agent is used as-is with no probe; a missing CLI then fails the sample. |
| `model` | agent default | Model id forwarded to the agent; a per-ask `model` overrides it. |
| `samples` | `3` | Agent invocations per ask — **cost is k runs per ask**, and answer resolution is 1/k. |
| `deterministic` | `false` | One greedy sample; probabilities are one-hot. |
| `concurrency` | `1` | Max samples in flight (sequential by default). |
| `timeoutMs` | `120000` | Budget for one sample; expiry raises `DecisionTimeoutError`. |

**Isolation.** Every ask samples in a fresh scratch directory under the runtime temp dir, removed
when the ask ends — success or failure. This is load-bearing, not tidiness: the claude one-shot shim
grants `--permission-mode acceptEdits --allowedTools Write Edit`, so the scratch directory is what
stops a decision from editing the caller's workspace. The driver never passes `continue`, `sessionId`
or `sessionDir`.

**Availability.** Detection runs on the first `ask` (never at registration), so an agent installed
later is picked up without rebuilding the maker; no agent at all raises `DecisionConfigError` with
code `AGENT`, which the hub reports as `reason: 'no-backend'` so the decision uses its fallback.

**Readiness without resolving.** `registry.configured()` returns the registered names whose static
configuration is satisfied — credential, env value or required option present — in registration
order. It runs no factory, touches no network or filesystem and spawns nothing, so it is safe to call
before routing work. Runtime availability is deliberately not modelled: a configured
`llm-agent`/`fm-local`/caller-run `kev-local` can still answer `no-backend` at ask time.

```ts
const registry = new DecisionMakerRegistry({ builtins: { env: processEnvLike } });
registry.configured();          // e.g. ['kev-local', 'llm-agent', 'fm-local', 'gemini']

// Or register only what is configured, decided once at construction:
const usable = new DecisionMakerRegistry({ builtins: { only: 'configured' } });
const two = new DecisionMakerRegistry({ builtins: { only: ['typesafe', 'gemini'] } });
```

Only `builtins.only` reads the environment at construction (it has to, to decide); the default path
stays lazy. An unknown name in `only` throws `DecisionRegistryError`.

`dispose(name?)` releases the resources of already-`resolve`d makers (reachable from a hub as
`hub.registry.dispose()`); a `laya-local` maker disposes the agent it loaded itself, while an agent
the caller passed in belongs to the caller and is never disposed. It never runs an unresolved factory just to
close it, ignores unknown names, and returns each entry to its unresolved state, so a later
`resolve` builds a fresh maker instead of handing back a closed one.

The same registry can be handed to `createDecisionHub({ registry })` or extended through
`createDecisionHub({ makers: { name: factory } })`.

## Adding a decision backend

Backends live inside this package (ADR-043): one module under `src/providers/<name>.ts` exporting
`create<Name>Provider` + `<Name>ProviderOptions`.

1. Implement `DecisionProvider` from `../contract/types`, importing the error taxonomy and validators
   from `../contract/*`. Platform access goes through `ts-runtime`; HTTP through `ts-infra`'s
   `APIClient`; a vendor SDK is allowed only under `src/providers/**`.
2. Return answers that pass `validateAnswers`, translate every transport failure into the
   `Decision*Error` taxonomy, and never invent a confidence the backend does not produce
   (ADR-030: sampled providers report empirical frequencies only).
3. Make it reachable by name: add it to `BUILTIN_MAKER_NAMES` and register a lazy factory in
   `DecisionMakerRegistry` (env fallback inside the factory, explicit `providerOptions` first), or
   leave it to consumers via `registry.register`.
4. Add its boundary to `.spur/rules/typescript/decision-boundaries.yaml` and an ADR entry in
   `docs/00_ADR.md`.

Capabilities every maker benefits from (routing, fallback, catalog features, registry
lifecycle) belong in this package.

## TypeSafe provider

`createTypesafeProvider(config)` (deprecated alias `createTypesafeDriver`) is the only module that
imports `@typesafe-ai/sdk` (0.7.0). It implements both `ask` and `askWithMeta` (reporting
`SystemOneResult.model` as `servedModel`).

```ts
import { createDecisionMaker, createTypesafeProvider } from '@gobing-ai/ts-ai-decision';

const decisions = createDecisionMaker({ provider: createTypesafeProvider({ apiKey }) });
```

There is no backend selector: `createDecisionMaker()` requires a `provider` (or the deprecated
`driver` synonym) and throws `DecisionConfigError` naming `provider` otherwise.

`@typesafe-ai/sdk` 0.7.0 raises its Node floor to 22 and compresses request bodies with zstd on
runtimes that support it (Bun does).

## References

- `docs/design/ai-decision-catalog.md` — full catalog field reference, hub and registry design.
- `docs/00_ADR.md` — ADR-033/040 (catalog + hub), ADR-043 (contract + embedded providers),
  ADR-044 (laya-local), ADR-045/046 (kev-local), and the superseded ADR-027/028/029/037/039/041/042.
