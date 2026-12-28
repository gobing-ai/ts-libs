# AI decision catalog and hub (`ts-ai-decision`)

Declarative layer over the `DecisionMaker`/`DecisionProvider` contract in `@gobing-ai/ts-ai-decision` (ADR-043)
([decision-maker.md](decision-maker.md)). A YAML **catalog** declares named, static decision points
whose shape follows TypeSafe AI's Jev question spec (`type` / `instructions` / `criteria`); a
**`DecisionHub`** loads catalogs and serves `decide(id, input)` with a fallback-guaranteed answer.
A **`DecisionMakerRegistry`** maps maker names to `DecisionMaker`s. It comes with the eight bundled
makers, consumers can register their own, and any decision can be routed to a maker by name.
Status: built 2026-10-03 — ADR-033.

Feature: [N](../features/N_declarative-ai-decision-catalog-and-hub-in-ts-ai-decision.md).

## Package

| Item | Value |
|------|-------|
| Name / source | `@gobing-ai/ts-ai-decision` / `packages/ai-decision` |
| Dependencies (`workspace:*`) | `ts-ai-runner` (coding-agent seam for `llm-agent`), `ts-infra` (hosted REST providers), `ts-runtime`, `@typesafe-ai/sdk` (pinned), `zod` |
| Optional dependencies | none — `laya-local` takes a caller-loaded laya-ts agent (ADR-044) |
| Other dependencies | `zod`, `@typesafe-ai/sdk` 0.7.0 (the `typesafe` driver; ADR-039 keeps it inside this package) |
| Shipped files | `dist`, `src`, `schemas/decision-catalog.schema.json`, `README.md` |
| Exports | `.`, `./schemas/*` and `./package.json`. ts-runtime resolves a `$schema` package specifier through `<pkg>/package.json`, which Bun allows without an export but Node's `require.resolve` rejects (`ERR_PACKAGE_PATH_NOT_EXPORTED`). `./schemas/*` lets editors and other standard resolvers reach the schema directly. rule-engine got the same two exports. |

The bundled makers are registered by default under their `BUILTIN_MAKER_NAMES` names
(§ Maker registry). Each embedded factory builds a provider passed to `createDecisionMaker({ provider })`.
The `laya-local` provider requires a caller-loaded laya-ts agent; a missing agent throws
`DecisionConfigError` with variable `agent`. Only `llm-agent` depends on ai-runner's coding-agent
surface. Provider modules spawn nothing at import time; platform checks run at construction.
A construction failure becomes a `no-backend` fallback. See
[consolidation](ai-decision-consolidation.md) for the provider options and dependency boundaries.

Catalog files are **YAML only** (`.yaml` / `.yml`), so authors can comment decisions. The loader
rejects other extensions. Parsing and `$schema` validation reuse `ts-runtime`'s
`parseStructuredConfig` (`packages/runtime/src/schema-validation.ts:74`), so the package adds no
YAML dependency and no platform-API import.

## Catalog file

```yaml
# yaml-language-server: $schema=../node_modules/@gobing-ai/ts-ai-decision/schemas/decision-catalog.schema.json
$schema: "@gobing-ai/ts-ai-decision/schemas/decision-catalog.schema.json"
version: 1
defaults:                       # optional; every key optional
  maker: typesafe               # a registered maker name; see BUILTIN_MAKER_NAMES
  model: jev-latest             # forwarded as the ask-level model; omit for the backend default
  minConfidence: 0.7            # 0..1; package default 0.7 when absent everywhere

decisions:
  category:
    type: choice
    description: Route an inbound support ticket   # documentation only here: `instructions` is authored
    instructions: "Classify this ${params.channel} ticket: ${params.instructions}"
    parameters:
      channel: { type: enum, values: [email, chat], default: email }
    criteria:                   # label -> description (null = undescribed); >= 2 labels
      bug_report: The user is reporting something that is broken or producing errors
      billing: Charges, invoices, refunds, subscriptions
      feature_request: The user is requesting new functionality
      account: Login, permissions, profile, security
    fallback: account           # must be a criteria label

  bug_severity:
    type: score
    description: How severe is the reported bug?
    parameters:
      component: string         # shorthand: type only -> required
      affected_users: { type: number, default: 10 }
    # no `instructions` key -> asks `description`; the caller's text is `state.input`
    criteria:                   # ordered rubric, index = level; >= 2 entries
      - Cosmetic; no impact to functionality
      - Broken or degraded feature in ${params.component}; workaround exists
      - Blocking issue; no workaround exists
    fallback: 1                 # integer level in [0, criteria.length - 1]
    maker: laya-local           # per-decision override

  refund_requested:
    type: noul
    description: Does the customer ask for a refund?
    criteria:                   # optional; Jev keys
      true: The customer explicitly asks for money back
      false: Anything else
    fallback: false             # boolean
    minConfidence: 0.8
```

### Field reference (normative)

Top level:

| Key | Required | Type | Notes |
|-----|----------|------|-------|
| `$schema` | no | string | Bundled package-specifier ref; validated when present |
| `version` | yes | `1` | Catalog format version |
| `defaults` | no | `{ maker?, model?, minConfidence? }` | Catalog-wide defaults |
| `decisions` | yes | map id → decision (≥ 1) | Ids match `^[a-z][a-z0-9_-]*$` |

Decision:

| Key | Required | Type | Notes |
|-----|----------|------|-------|
| `type` | yes | `choice` \| `score` \| `noul` | Jev question type |
| `description` | no | string | What the decision asks. Shown by `describe()`; also sent to the model when `instructions` is not authored or renders blank |
| `instructions` | no | Jev entry: string, JSON object or array | The question, templated. Defaults to `description`, or to the caller's text when there is none |
| `parameters` | no | map name → param | Names match `^[a-z][a-zA-Z0-9_]*$`; `instructions` and `input` are reserved |
| `criteria` | choice: yes; score: yes; noul: no | choice: map label → entry\|null (≥ 2); score: list of entry\|null (≥ 2); noul: `{ true?, false? }` | Description strings are templated; labels are not |
| `fallback` | yes | choice: a label; score: integer level; noul: boolean | Required, so `decide` always has a concrete answer |
| `minConfidence` | no | number 0..1 | Overrides `defaults.minConfidence` |
| `maker` | no | maker name, or a non-empty ordered list of names (ADR-040), each `^[a-z][a-z0-9-]*$` | Overrides `defaults.maker`. Every name must be registered when the catalog is loaded into a hub |
| `shadow` | no | one maker name, `^[a-z][a-z0-9-]*$` | Asked beside the primary on the same request and reported as `result.shadow`; never served. Must be registered at load. Not available on `defaults` |
| `model` | no | string | Overrides `defaults.model` |

Unknown keys are rejected at every level (`additionalProperties: false` / zod `.strict()`).

### Parameters

A parameter is either the shorthand `name: <type>` or the full form
`name: { type, default?, values?, description? }`.

| `type` | Accepted input | Substitutes as |
|--------|----------------|----------------|
| `string` | string | verbatim |
| `number` | finite number | `String(n)` |
| `boolean` | boolean | `"true"` / `"false"` |
| `enum` | one of `values` (strings, ≥ 1) | verbatim |
| `json` | any JSON value | `JSON.stringify(v)` |

- **Required means no default.** A parameter with a `default` key is optional; one without (including
  every shorthand) is required. `default: null` makes a parameter optional with no value; it
  substitutes as `""` and is omitted from the state.
- `default` must match the declared type, and for `enum` must be one of `values` (checked at load).
- Unknown input keys are rejected. The parameter list plus `instructions` is the whole input
  contract.

### The reserved `instructions` parameter

Every decision implicitly has an optional `instructions` parameter: type `string`, default `""`.
It carries the end user's or external system's text for the model to evaluate. Authors cannot
declare it under `parameters`; that is a load error.

Jev separates the question (`instructions`) from the evidence (`state`) for every question type
(<https://docs.typesafe.ai/primitives>, <https://docs.typesafe.ai/concepts/state>). It has no
question-level `description`; that key is this catalog's own.

- The caller's text is sent as `state.input`, so authors cannot declare a parameter named `input`.
- The question is the authored `instructions`, else `description`. Blank rendered instructions
  also ask `description`. Refer to the text as `` `input` `` in the question.
- A template (`instructions` or criteria) that embeds `${params.instructions}` keeps the text in
  the question, and `state` does not repeat it. Prefer `state.input` for new decisions.
- With neither `instructions` nor `description`, the caller's text is the question.

### Variable replacement

The syntax matches `ts-dual-workflow-engine`'s `${namespace.key}` resolver
(`packages/dual-workflow-engine/src/variables.ts`), with a single namespace, `params`.

- **Where:** every string leaf of `instructions` and of `criteria` descriptions, recursing into JSON
  objects and arrays. Criteria labels, `fallback`, `maker` and `model` are never templated, so the
  answer vocabulary stays static.
- **What:** `${params.<name>}`, where `<name>` is a declared parameter or `instructions`.
  Substitution happens once per `decide`, before the backend call.
- **Load-time check:** a `${...}` reference to an undeclared parameter, or to any other namespace,
  fails the load. In particular `${env.X}` is rejected, so environment values and secrets can
  never reach a prompt.
- **No escaping:** no escape syntax is needed until someone requires a literal `${params.…}`.

### Request mapping (Jev)

One `decide` call sends exactly one question, through the neutral surface:

| Jev request field | Value |
|-------------------|-------|
| `state` | Resolved declared parameters (excluding null values), plus the caller's text as `input` unless a template embeds it, as a JSON object; `null` when none |
| `questions` | `{ [decisionId]: { type, instructions: <rendered>, criteria: <rendered> } }` |
| `model` | Decision `model` → `defaults.model` → omitted |

The neutral surface maps the fields itself: `q.choice(prompt, labels)`, `q.score(prompt, rubric)`,
and `q.noul(prompt, { yes: criteria.true, no: criteria.false })`. The driver turns these back into
the Jev wire format, so the catalog never touches the SDK.

### Load-time checks (fail loud, all-or-nothing per catalog)

1. Extension is `.yaml` / `.yml`. The YAML parses with unique keys. The JSON Schema passes (when
   `$schema` is present). The zod schema passes.
2. `fallback` is in the type's vocabulary: a declared label, an integer level within the rubric, or
   a boolean.
3. Every `${...}` reference is `${params.<declared or instructions>}`.
4. Every `default` matches its type and enum `values`. No parameter is named `instructions`.
5. In a hub, decision ids are unique across all loaded catalogs, and every `maker` name
   (decision or `defaults`) is registered in the hub's registry. The loader alone is
   registry-agnostic, so this check runs in `hub.load`.

Violations throw `DecisionCatalogError { source, decisionId?, field?, message }`, and a failing
catalog registers nothing.

## Deviations from the starting sample

| Sample | Fixed schema | Why |
|--------|--------------|-----|
| `kind:` on one decision, `type:` on others | `type:` everywhere | One key; `type` is Jev's wire name, so a decision reads as a Jev question plus extras |
| Repeated `default:` keys under `parameters` | `name: <type>` or `name: { type, default }` | The sample is invalid YAML. `yaml` rejects it with `Map keys must be unique` |
| Decision ids at the top level | Under `decisions:` | Leaves room for `$schema`, `version` and `defaults` without colliding with an id |
| No fallback | `fallback` required | The "concrete and solid response" guarantee needs a declared answer when the model cannot give one |
| No question text | Optional templated `instructions` (defaults to `description`) | Uses Jev's own field name. Authors can wrap caller text with context |
| noul without criteria | Optional `criteria: { true, false }` | Jev's wire keys; YAML parses them as string keys |
| — | `maker:` names a registered DecisionMaker | One string picks a built-in or consumer-registered maker |

## API

```ts
export function loadDecisionCatalog(path: string, options?: CatalogLoadOptions): Promise<DecisionCatalog>;
export function parseDecisionCatalog(content: string, source: string, options?: CatalogLoadOptions): Promise<DecisionCatalog>;

export interface CatalogLoadOptions {
    validateSchema?: boolean;                    // default true — honour top-level $schema
    fileSystem?: Pick<FileSystem, 'readFile'>;   // ts-runtime FileSystem; default createNodeFileSystem()
}

/** A maker, or a lazy factory for one. Factories run on first use and are memoised on success. */
export type MakerSource = DecisionMaker | (() => DecisionMaker | Promise<DecisionMaker>);

export interface BuiltinMakerOptions {
    /** Typed per-name options; explicit values win over environment fallbacks. */
    readonly providerOptions?: BuiltinProviderOptions;
    /** Read lazily inside factories; defaults to getProcessEnv(). */
    readonly env?: Record<string, string | undefined>;
    /**
     * Registration filter (task 0132 R2): 'configured' registers only the statically configured
     * built-ins, evaluated once at construction; a name list registers exactly those, in
     * BUILTIN_MAKER_NAMES order (an unknown name throws DecisionRegistryError).
     */
    readonly only?: 'configured' | readonly BuiltinMakerName[];
}

export class DecisionMakerRegistry {
    /** Pre-registers all eight BUILTIN_MAKER_NAMES unless `builtins: false` (or `only` narrows them). */
    constructor(options?: { builtins?: BuiltinMakerOptions | false });
    register(name: string, source: MakerSource): this;   // DecisionRegistryError: bad name or already registered
    has(name: string): boolean;
    names(): string[];
    /**
     * Registered names whose static configuration is satisfied, in registration order (task 0132 R1).
     * Pure: no factory run, no network, no filesystem, no spawn. Runtime availability is not modelled.
     */
    configured(): string[];
    resolve(name: string): Promise<DecisionMaker>;        // UnknownDecisionMakerError; factory errors propagate, not memoised
}

export interface DecisionHubOptions {
    registry?: DecisionMakerRegistry;   // default new DecisionMakerRegistry()
    defaultMaker?: string;              // used when neither decision nor catalog names a maker; default 'typesafe'
    now?: () => number;                 // clock for durationMs; default Date.now
}

export interface DecideOptions {
    maker?: string;                     // per-call maker name; wins over catalog and hub defaults
}

export class DecisionHub {
    constructor(options?: DecisionHubOptions);  // UnknownDecisionMakerError when defaultMaker is unregistered
    readonly registry: DecisionMakerRegistry;
    load(catalog: DecisionCatalog): void;           // DecisionCatalogError: duplicate id or unregistered maker
    loadFile(path: string, options?: CatalogLoadOptions): Promise<void>;
    list(): DecisionSummary[];                       // { id, type, description, source }
    describe(id: string): DecisionDescriptor;        // parameters (incl. instructions), criteria, fallback, minConfidence, maker, model
    decide(id: string, input?: Record<string, Json>, options?: DecideOptions): Promise<DecisionResult>;
}

/** One call from config to a ready hub: build the registry, register `makers`, then load `catalogs` in order. */
export function createDecisionHub(options?: DecisionHubOptions & {
    builtins?: BuiltinMakerOptions | false;          // ignored when `registry` is supplied
    makers?: Record<string, MakerSource>;
    catalogs?: string[];
    catalogOptions?: CatalogLoadOptions;
}): Promise<DecisionHub>;

export type DecisionResult =
    | (ResultBase & { type: 'choice'; value: string })
    | (ResultBase & { type: 'score'; value: number })        // expected score; may fall between levels
    | (ResultBase & { type: 'noul'; value: boolean; probability: number | null });

interface ResultBase {
    id: string;
    confidence: number | null;      // null only when no answer was obtained
    source: 'model' | 'default';
    reason: 'accepted' | 'low-confidence' | 'no-backend' | 'timeout' | 'error';
    maker: string;                  // registry name that was selected
    durationMs: number;
    error?: DecisionErrorInfo;      // only for no-backend | timeout | error; { name, message } <= 500 chars
}
```

`describe` and `list` never construct a `DecisionMaker` or driver.

Typical consumer:

```ts
const hub = await createDecisionHub({
    catalogs: ['decisions/support.yaml'],
    makers: { 'scripted-judge': () => createDecisionMaker({ driver: myDriver }) },
});
const r = await hub.decide('category', { instructions: ticketText, channel: 'chat' });
const r2 = await hub.decide('category', { instructions: ticketText }, { maker: 'fm-local' });
```

## Maker registry

- **Names** match `^[a-z][a-z0-9-]*$`. Registering a name twice throws `DecisionRegistryError`.
  To configure a built-in differently, pass `builtins` options or start from `builtins: false` and
  register your own.
- **Built-ins:** `typesafe`, `kev-local`, `llm-agent`, `fm-local`, `laya-local`, `clef`, `gemini`,
  `openai`, in that order. Each uses `createDecisionMaker({ provider })` over its embedded factory,
  configured through `providerOptions[name]` and `env` (see [provider options](ai-decision-consolidation.md#registry-built-ins)).
- **Laziness:** a factory runs on the first `resolve` and its maker is memoised. A failed factory is
  not memoised, so a later call retries. Registering never builds anything.
- **Sharing:** one registry can back several hubs. The registry is generic and does not depend on
  catalogs, so code without a catalog can use it to pick makers by name.

## `decide` algorithm

1. An unknown id throws `UnknownDecisionError`, and an unregistered per-call maker or shadow (or
   an empty or repeating per-call chain) throws `UnknownDecisionMakerError`. Input that breaks the parameter contract throws
   `DecisionInputError { decisionId, param, message }`. Neither case makes a backend call.
2. Resolve parameters: declared defaults, overlaid by input, plus `instructions` (default `""`).
3. Render `instructions` and `criteria` (§ Variable replacement), then build one question of the
   declared type.
4. Select the maker name: per-call `options.maker`, then the decision's `maker`, then the catalog's
   `defaults.maker`, then the hub's `defaultMaker` (default `typesafe`). A per-call name that is not
   registered throws `UnknownDecisionMakerError` before any backend call; it is a caller error.
   Catalog names were already checked at load. `registry.resolve(name)` builds lazily, and a
   factory or construction failure is a `no-backend` outcome, not a throw.
5. `maker.ask({ state, questions: { [id]: question }, model })`, with exactly one question per call.
   A maker chain repeats steps 4–7 per name until one answers, and a shadow asks the same request
   beside it (§ Maker chains, shadow and diagnostics).
6. Confidence and value:
   - choice / score: `confidence` comes from the answer.
   - noul: `p` is the yes-probability, `confidence = max(p, 1 - p)`, and the value is `p >= 0.5`.

   Below the effective `minConfidence` (decision, then `defaults`, then 0.7), return the fallback
   with `low-confidence`.
7. The hub validates the returned answers against the rendered request with the shared
   `validateAnswers` validator from `./contract/validation` — for every resolved maker, a directly registered
   one included — before the confidence gate. Errors from steps 4–5 and a malformed answer resolve to
   the fallback:
   - `DecisionConfigError` → `no-backend`
   - `DecisionTimeoutError` → `timeout`
   - any other error, including an invalid answer reported as `DecisionBackendError` → `error`

Fallback results carry `source: 'default'`, the declared fallback `value`, and whatever
`confidence` was observed (null when none), and always the selected `maker` name. `decide` never rejects for steps 4–7.

## Maker chains, shadow and diagnostics (ADR-040)

Built for feature O2 (tasks 0117-0119): maker chains, shadow makers and the failure diagnostics
(`error`, `attempts`, `shadow`). All three keep the fallback contract: `decide` never rejects
for backend outcomes.

### Surface changes

```ts
type MakerRef = string | readonly string[];          // non-empty list; each name ^[a-z][a-z0-9-]*$

// Catalog: decision.maker and defaults.maker accept MakerRef; decision.shadow?: string.
interface DecideOptions {
    maker?: MakerRef;                                 // per-call chain; wins over catalog and hub
    shadow?: string;                                  // per-call shadow; wins over decision.shadow
}

interface DecisionErrorInfo { name: string; message: string }      // message capped at 500 chars

interface DecisionAttempt {
    maker: string;
    reason: 'accepted' | 'low-confidence' | 'no-backend' | 'timeout' | 'error';
    durationMs: number;
    error?: DecisionErrorInfo;
}

interface ResultBase {                                // existing fields unchanged
    error?: DecisionErrorInfo;                            // only for no-backend | timeout | error
    attempts?: readonly DecisionAttempt[];            // only when more than one maker was tried
    shadow?: ShadowOutcome;                           // only when a shadow was named
}

interface ShadowOutcome {
    maker: string;
    value?: string | number | boolean;                // absent when the shadow produced no valid answer
    confidence: number | null;
    reason: DecisionAttempt['reason'];
    durationMs: number;
    error?: DecisionErrorInfo;
}

interface DecisionDescriptor {                        // existing fields unchanged
    maker: string;                                    // first name of the effective chain
    makers: readonly string[];                        // full effective chain
    shadow?: string;
}
```

Frozen names: `MakerRef`, `DecisionErrorInfo`, `DecisionAttempt`, `ShadowOutcome`, result fields `error`,
`attempts`, `shadow`, descriptor fields `makers`, `shadow`, catalog key `shadow`, option `shadow`.
(`DecisionErrorInfo`, not `DecisionError`, the contract error base class.)

### Algorithm (replaces `decide` steps 4–7)

1. Resolve the effective chain (per call → decision → `defaults` → hub `defaultMaker`) to a list. An
   empty list, an invalid name or (per call) an unregistered name throws before any backend call;
   catalog lists are checked at `load` with the existing `DecisionCatalogError`.
2. For each maker in order: run today's single-maker body (resolve → ask → validate → confidence gate).
   - valid answer (accepted or `low-confidence`) → stop; return it.
   - `no-backend` / `timeout` / `error` → record the attempt with its `error`; continue.
3. All makers failed → declared fallback with the **last** attempt's reason, `maker` and `error`.
4. `attempts` is set iff the chain tried more than one maker; `durationMs` covers the whole call.
5. Shadow: when an effective shadow exists, start it with `Promise.allSettled` beside step 2 on the same
   request object; never let it throw out of `decide`. An unregistered per-call shadow throws in
   step 1 like a per-call maker; a shadow that equals the maker that answered is still run (no dedupe).

Anti-patterns: advancing on `low-confidence` (cascade — out of scope until confidence is
calibrated); retries of the same maker inside the chain; a shadow callback, queue or background
promise that outlives `decide`; putting `error.stack` or request text into `DecisionErrorInfo`.

## Non-goals

These are out of scope (see feature N `### Out of scope`):

- network transport, caching, and batching several decisions into one request
- persistence
- call-time (dynamic) questions
- JSON catalogs
- template logic beyond `${params.*}` substitution
