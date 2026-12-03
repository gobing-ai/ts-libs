---
schema_version: 1
id: "O4"
name: "Consolidate decision contract and providers into ts-ai-decision"
status: done
priority: P2
tags: []
created_at: "2026-12-02T19:52:27.859Z"
updated_at: "2026-12-03T03:14:20.945Z"
---

# O4: Consolidate decision contract and providers into ts-ai-decision

## Goal

Make `@gobing-ai/ts-ai-decision` the single package downstream projects install for typed decisions. It owns the neutral `DecisionMaker` contract and a `DecisionProvider` seam that every decision model implements. It embeds every supported provider (TypeSafe, Kev, `llm-agent`, schema-constrained fm, laya-ts ONNX, Clef, Gemini Decision 1, GPT-6 Luna) at its latest upstream model version, and reuses the existing hub for fallback chains, shadow makers and guaranteed fallbacks. `ts-ai-runner` returns to being a coding-agent runner with no decision code, and the five per-backend packages are retired.

## Scope

- In: moving the decision contract (types, `createDecisionMaker`, errors, validators, sampled-driver core) from `ts-ai-runner` into `ts-ai-decision`; removing decision exports and the deprecated backend selectors from `ts-ai-runner`.
- In: the `DecisionProvider` interface (renamed `DecisionDriver` seam) with a one-release deprecated `DecisionDriver` alias.
- In: embedded providers in `ts-ai-decision`: `typesafe`, `kev-local` (TypeSafe wire against a local Kev server), `llm-agent` (incl. `agent: 'fm'`), `fm-local` (`fm respond --schema`), `laya-local` (laya-ts ONNX through a structural `predict` port, no npm dependency), `clef` (+ `clef-omni`), `gemini`, `openai`; all pre-registered as named built-in makers.
- In: version check of every provider against upstream (TypeSafe SDK 0.7.0, gemini-decision-1, gpt-6-luna, clef/clef-flash/clef-omni, laya v0.5.12).
- In: retiring `ts-decision-fm`, `ts-laya-mlx`, `ts-decision-clef`, `ts-decision-gemini`, `ts-decision-openai` from the workspace (packages, tsconfig paths, spur rules, lockfile), dropping `@johnhenry/laya`/MLX.
- In: new dated ADRs superseding conflicting parts of ADR-027/028/029/037/039/041/042; sync of 03/04 docs, design satellites, package READMEs and CHANGELOG migration notes; breaking change targets lockstep 0.9.0.
- Out: managing the Kev Python server process (follow-up O5); the library only connects to it.
- Out: `npm deprecate` of retired packages and any publish/release action (follow-up O6, operator-run).
- Out: migrating Spur, knowledge-kit or other downstream repos.
- Out: a new orchestration engine; the existing `DecisionHub`/registry is the core and stays.
- Out: bundling or exporting laya ONNX weights, or vendoring laya-ts source.

## Acceptance Criteria

```gherkin
Feature: Consolidate decision contract and providers into ts-ai-decision

  @core
  Scenario: R1 — ts-ai-decision exports the full DecisionMaker contract and ts-ai-runner exports none of it
    # covers: I1
    Given the workspace after consolidation
    When a consumer imports DecisionMaker, createDecisionMaker, q, the Question and Answer types, the DecisionError taxonomy, validateQuestions, validateAnswers and createSampledDriver from @gobing-ai/ts-ai-decision
    Then every symbol resolves from that package alone
    And @gobing-ai/ts-ai-runner exports no decision symbol and no decision backend selector, and has no src/decision directory

  @core
  Scenario: R2 — DecisionProvider is the one seam every decision model implements, with a deprecated DecisionDriver alias
    # covers: I2
    Given a custom object with name and ask, plus optional askWithMeta and dispose
    When it is typed as DecisionProvider and passed to createDecisionMaker({ provider })
    Then the maker answers through it and validates the answers exactly as before
    And DecisionDriver is still exported as a type alias of DecisionProvider marked @deprecated, and createDecisionMaker({ driver }) is accepted as a deprecated synonym of provider

  @core
  Scenario: R3 — Every embedded provider is a named built-in maker that DecisionHub can chain
    # covers: I3, I7, I11
    Given a DecisionMakerRegistry constructed with default built-ins
    When the registry lists its makers
    Then it contains typesafe, kev-local, llm-agent, fm-local, laya-local, clef, gemini and openai, each constructed lazily on first resolve
    And a catalog decision with maker ["kev-local", "llm-agent"] falls through to llm-agent when kev-local is unreachable, records both attempts, and still returns the declared fallback when every maker fails

  @core
  Scenario: R4 — Hosted Clef provider supports clef, clef-flash and clef-omni
    # covers: I4, I13
    Given a Clef provider with an explicit account id, token and injected fetch
    When it asks choice, score and noul questions with model clef-omni, and separately with clef and clef-flash
    Then it calls the Workers AI endpoint for the requested model and returns validated answers
    And any other model name is rejected with DecisionConfigError before a request is sent

  @core
  Scenario: R5 — Hosted Gemini Decision 1 and GPT-6 Luna providers answer from ts-ai-decision without vendor SDKs
    # covers: I5, I6, I13
    Given gemini and openai providers created from @gobing-ai/ts-ai-decision with explicit api keys and injected fetch
    When each asks choice, score and noul questions
    Then gemini sends POST /v1beta/decisions with model gemini-decision-1 and openai sends POST /v1/decisions with model gpt-6-luna
    And ts-ai-decision declares no @google/genai or openai dependency

  @core
  Scenario: R6 — llm-agent turns any installed coding agent, including fm, into a sampled decision provider
    # covers: I7, I8
    Given an llm-agent provider with an injected prompt runner and agent "fm"
    When it asks a choice question with k samples
    Then each sample runs as an isolated one-shot prompt in a scratch directory and probabilities are sample frequencies
    And fm is never auto-selected when no agent is named

  @core
  Scenario: R7 — fm-local keeps schema-constrained answers from fm respond --schema
    # covers: I8
    Given an fm-local provider with an injected ProcessExecutor
    When it asks a choice question
    Then the executed argv contains "respond" and "--schema" with the enum schema built by the sampled-driver core
    And the answers equal those the retired ts-decision-fm driver produced for the same fixture

  @core
  Scenario: R8 — laya-local adapts a caller-supplied laya-ts agent through a structural predict port
    # covers: I10, I13
    Given an object exposing predict(state, questions) that returns laya-ts SystemOneResult choice, score and noul answers
    When createLayaProvider({ agent }) asks choice, score and noul questions
    Then the laya answers are mapped to the neutral ChoiceAnswer, ScoreAnswer and NoulAnswer shapes with probabilities preserved
    And ts-ai-decision has no dependency on laya-ts, @johnhenry/laya or any MLX package, and resolving laya-local without a supplied agent yields DecisionConfigError mapped by the hub to reason no-backend

  @core
  Scenario: R9 — kev-local speaks the TypeSafe System One wire to a local Kev server
    # covers: I11, I12
    Given a kev-local provider with default options and an injected fetch
    When it asks a noul question
    Then the request goes to http://127.0.0.1:8008 using the TypeSafe System One wire with model kev-latest and a non-empty placeholder key
    And baseURL and model overrides are honored, and a refused connection surfaces as DecisionBackendError so the hub reports no-backend

  @edge
  Scenario: R10 — Every provider maps credential, rate-limit, timeout and malformed-response failures to the DecisionError taxonomy
    # covers: I4, I5, I6, I9, I11
    Given each hosted or HTTP provider with an injected fetch returning 401, 429, a timeout or malformed JSON
    When ask() is invoked
    Then it throws DecisionAuthError, DecisionRateLimitError, DecisionTimeoutError or DecisionBackendError respectively without leaking credentials or raw HTTP bodies beyond the capped message

  @core
  Scenario: R11 — The five per-backend packages are retired from the workspace
    # covers: I14
    Given the workspace after consolidation
    When packages/, root tsconfig paths, package manifests, bun.lock and .spur/rules are inspected
    Then packages/decision-fm, packages/laya-mlx, packages/decision-clef, packages/decision-gemini and packages/decision-openai do not exist and nothing references their package names
    And bun run spur-check and bun run build pass for every remaining package

  @core
  Scenario: R12 — ADRs and docs record the consolidation with migration notes
    # covers: I15, I13
    Given docs/00_ADR.md, docs/03_ARCHITECTURE.md, docs/04_DESIGN.md, the decision design satellites, packages/ai-decision/README.md, packages/ai-runner/README.md and CHANGELOG.md
    When a reader looks up the decision surface
    Then a new dated ADR states that ts-ai-decision owns the contract and all providers and names the superseded parts of ADR-027/028/029/037/039/041/042
    And the CHANGELOG 0.9.0 section carries a BREAKING CHANGE migration table from each retired import to its ts-ai-decision replacement, including the upstream model versions checked
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0123 | Move the decision contract into ts-ai-decision as DecisionProvider | done |
| 0124 | Embed hosted Clef, Gemini and OpenAI providers in ts-ai-decision | done |
| 0127 | Retire the five per-backend decision packages and record the 0.9.0 migration | done |
| 0125 | Embed fm-local and laya-local providers in ts-ai-decision | done |
| 0126 | Register eight lazy built-in providers including kev-local | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-02T23:01:55.989Z backlog → active (system)
- 2026-12-03T03:14:20.580Z active → verifying (system)
- 2026-12-03T03:14:20.945Z verifying → done (system)

