# Changelog

All notable changes to the `@gobing-ai/ts-*` packages are documented here.

This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html), and the
format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). All packages are
versioned in **lockstep** — a single version number covers every package in the monorepo.

## [Unreleased]

### Fixed

- fix(runtime): `NodeProcessExecutor.run` honors `envMode: 'replace'`; it previously passed the full parent environment to the child. `run` and `runStreaming` now give the child an empty environment when `replace` is set without `env`.
- fix(runtime, rule-engine): `walkDir` skips a subdirectory, and `scanFiles` a file, that is deleted while the scan runs, instead of failing the whole scan with `ENOENT`. A missing scan root and every other error still fail.
- fix(llm-jsonl-importer): pi subagent runs stored as `<run>/run-N/session.jsonl` get the session id `<run>-run-N` instead of all sharing `session`. Rows already imported keep the old id.
- fix(llm-jsonl-importer): pi replies store the provider's `responseId` as `request_id`, so a reply that pi writes to two files can be counted once.

### Changed

- perf(llm-jsonl-importer): `history_tool_call` is indexed by `(message_hash, tool_name)` and `(tool_name, message_hash)`; the single-column `idx_history_tool_call_message_hash` and `idx_history_tool_call_tool_name` they supersede are dropped the next time the import schema is applied. No history rows change (schema 0.9.9).
  <!-- src: packages/llm-jsonl-importer/src/schema-sql.ts:99 · confidence: HIGH -->

## [0.9.13] - 2026-12-28

### Fixed

- fix(ai-decision): the caller's `instructions` text is sent as evidence in `state.input`, and the question is the authored `instructions`, else the `description`, for choice, score and noul alike, as Jev specifies. Previously the text replaced the question when no `instructions` were authored, and was silently dropped when an authored template did not embed it. Templates that embed `${params.instructions}`, and decisions with neither key, send the same prompt as before. `input` is now a reserved parameter name: a catalog that declares it fails to load.
  <!-- src: packages/ai-decision/src/params.ts:129, packages/ai-decision/src/catalog.ts · confidence: HIGH -->

## [0.9.12] - 2026-12-26

### Fixed

- fix(llm-jsonl-importer): pi subagent usage summaries echoed into the parent transcript (a `usage` record of kind `subagent`, or a `toolResult` message) contribute no tokens or cost, and a recorded `usage.cost.total` takes precedence over the flat-rate estimate (3664d599).
  <!-- src: packages/llm-jsonl-importer/src/mappers.ts:1383, packages/llm-jsonl-importer/src/mappers.ts:1391 · confidence: HIGH -->

### Other

- chore(project): the `coder` agent member in the spur project config uses the `claude-sonnet` executor instead of `claude` (c2aafbcd).
  <!-- src: .spur/config.yaml:37 · confidence: HIGH -->

## [0.9.11] - 2026-12-25

### Fixed

- fix(runtime, rule-engine): `walkDir` skips a subdirectory, and `scanFiles` a file, that is deleted while the scan runs, instead of failing the whole scan with `ENOENT`; a missing scan root and every other error still fail (5775c42a).
  <!-- src: packages/runtime/src/fs.ts:101, packages/rule-engine/src/evaluators/file-discovery.ts:141 · confidence: HIGH -->
- fix(llm-jsonl-importer): pi subagent runs stored as `<run>/run-N/session.jsonl` get the session id `<run>-run-N` instead of all sharing `session`, and pi replies store the provider's `responseId` as `request_id` so a reply written to two files is counted once; rows already imported keep the old id (94a84216).
  <!-- src: packages/llm-jsonl-importer/src/mappers.ts:2309, packages/llm-jsonl-importer/src/mappers.ts:1412 · confidence: HIGH -->

### Changed

- docs(CHANGELOG.md): record the runtime mid-scan skip, the pi subagent session ids and the reply `request_id` under `[Unreleased]` (dfd0864f).
  <!-- src: CHANGELOG.md:14, CHANGELOG.md:15, CHANGELOG.md:16 · confidence: HIGH -->

### Other

- chore(project): the spur project config sets `agent.default` to the `coder` role instead of `pi` (85de7322).
  <!-- src: .spur/config.yaml:32 · confidence: HIGH -->

## [0.9.10] - 2026-12-25

### Fixed

- fix(runtime): `NodeProcessExecutor.run` honors `envMode: 'replace'`; it previously passed the full parent environment to the child. `run` and `runStreaming` now give the child an empty environment when `replace` is set without `env` (6b54533e).
  <!-- src: packages/runtime/src/process-executor.ts:319, packages/runtime/src/process-executor.ts:468, packages/runtime/src/process-executor.ts:815 · confidence: HIGH -->

## [0.9.8] - 2026-12-23

### Fixed

- fix(rule-engine): content-scanning evaluators report a `scan:oversized` finding with the file path and size when `scanFiles` skips an in-scope file over the 2,000,000-byte cap, at rule severity with `kind: 'error'` for `secrets-scanner` and at `info` severity for the other evaluators (33fff9ec).
  <!-- src: packages/rule-engine/src/evaluators/file-discovery.ts:133, packages/rule-engine/src/evaluators/oversized-file-findings.ts:40, packages/rule-engine/src/evaluators/oversized-file-findings.ts:44, packages/rule-engine/src/evaluators/secrets-scanner-evaluator.ts:75 · confidence: HIGH -->

## [0.9.6] - 2026-12-19

### Added

- feat(infra): scheduler jobs accept an optional boolean `enabled`; an omitted value means active, a non-boolean rejects bootstrap config at `bootstrap.scheduler.jobs.<index>.enabled`, and normalization preserves the flag on both the interval and cron job shapes (4413a54f).
  <!-- src: packages/infra/src/application-node.ts:151, packages/infra/src/application-node.ts:204, packages/infra/src/scheduler/types.ts:51 · confidence: HIGH -->

## [0.9.5] - 2026-12-15

### Added

- feat(ai-decision): `gemini-decision-2` is selectable on the `gemini` provider through the exported `GEMINI_DECISION_MODELS`, while the default stays `gemini-decision-1` (a3665cb3). Decision 2 shares the `/v1beta/decisions` endpoint and request/response shape but widens `noul` probabilities to the full [0, 1] range and makes `score` confidence spread-aware, so callers must recalibrate thresholds before switching.
  <!-- src: packages/ai-decision/src/providers/gemini.ts:20, packages/ai-decision/src/providers/gemini.ts:267 · confidence: HIGH -->

### Fixed

- fix(ai-decision): the `gemini` provider sends `noul` yes/no criteria under the documented `true_description`/`false_description` keys instead of `true`/`false`, and enforces the Decisions API question-key rule `[A-Za-z0-9_-]{1,64}` instead of `^[A-Za-z0-9_.-]{1,100}$`, so a dotted or overlong key fails locally as `DecisionRequestError` rather than as an HTTP 400.
  <!-- src: packages/ai-decision/src/providers/gemini.ts:44, packages/ai-decision/src/providers/gemini.ts:156 · confidence: HIGH -->

## [0.9.4] - 2026-12-14

### Fixed

- fix(ts-utils, ts-runtime): `isPlainObject` now accepts only plain objects (`Object.prototype` or a null prototype), so `Date`, `Map`, `Set`, `RegExp`, `URL` and class instances are no longer walked as empty objects — `deepMerge` replaces them wholesale, `flattenKeys` JSON-stringifies them, and `interpolateTree` and `deepFreeze` leave them unchanged; ts-runtime drops its duplicate helper and imports the ts-utils one.
  <!-- src: packages/utils/src/object.ts:2, packages/utils/src/object.ts:24, packages/runtime/src/config.ts:119 · confidence: HIGH -->
- fix(llm-jsonl-importer): tool-call rows record `started_at` from the issuing message's timestamp for `claude`, `pi`, `omp`, `codex`, `agy` and `deepseek` (grok and gemini keep their existing bounds), and the duration attach writes `started_at = COALESCE(?, started_at)` so a wall-time result keeps that start and never NULLs it — `completed_at` stays NULL there, keeping native wall-time and fallback rows distinguishable.
  <!-- src: packages/llm-jsonl-importer/src/mappers.ts:1307, packages/llm-jsonl-importer/src/jsonl-importer-dao.ts:530 · confidence: HIGH -->

## [0.9.3] - 2026-12-14

### Added

- feat(ai-runner): `gemini-api` and `fx` register as tier-1 coding agents (a92ff2e2). Both carry help, version,
  prompt and auth commands, a session capability row (`verifiedAgainst` `0.5.0` / `0.0.20`), a doctor
  auth probe, README rows and the refreshed golden transcript; `gemini-api-cli` aliases `gemini-api`,
  and `fm` stays last in `DISPLAY_ORDER`.
  <!-- src: packages/ai-runner/src/agents/shims.ts:231, packages/ai-runner/src/agents/shims.ts:266, packages/ai-runner/src/agents/shims.ts:575 · confidence: HIGH -->

### Fixed

- fix(ai-runner): an `fx` auth probe that terminates without an exit code (killed by a signal) now
  reports `unknown` instead of treating the missing code as success (6812c551).
  <!-- src: packages/ai-runner/src/agents/auth-shims.ts:172 · confidence: HIGH -->

### Changed

- docs(features): tasks 0131–0134 moved off the root `O` feature or an empty edge to child features
  `O7`, `O8`, `N2` and `A4`; `P` moved under `A` as `A5` (gemini-api) and `A6` (fx), with the new
  satellites filled and the feature index refreshed (4e6a6170).

### Other

- test(ai-runner): the fake turn child harness reads stdout through `readLines`, waits for its ready
  frame before feeding input, and closes stdin in `finally` so sleeping scripts exit (0752f2cf).
  <!-- src: packages/ai-runner/tests/testing/fake-turn-agent.test.ts:34, packages/ai-runner/tests/testing/fake-turn-agent.test.ts:39 · confidence: HIGH -->
- test(ai-runner): per-test budgets on the real-child turn-session cases are raised to 15–20 s so
  host load no longer trips them (4112a558).
  <!-- src: packages/ai-runner/tests/turn-session.test.ts:24, packages/ai-runner/tests/testing/fake-turn-agent.test.ts:75 · confidence: HIGH -->

## [0.9.2] - 2026-12-11

### Added

- feat(ai-decision): `CatalogLoadOptions.resolve` lets `loadDecisionCatalog` / `parseDecisionCatalog`
  hand ts-runtime a package resolver for `$schema` specifiers that `node_modules` cannot serve, as in
  a Bun standalone binary. The option is forwarded to `parseStructuredConfig`; JSON-schema and
  semantic validation stay on unless `validateSchema` says otherwise.
  <!-- src: packages/ai-decision/src/catalog.ts:36, packages/ai-decision/src/catalog.ts:78 · confidence: HIGH -->

### Fixed

- fix(ai-runner): `TurnSession.startTurn` honors `timeoutMs` and `signal`, which were declared but
  ignored. A deadline (0–2147483647 ms, else `RangeError`, since a larger value overflows
  `setTimeout` and fires after ~1ms) or an abort requests native
  cancellation behind the existing cancel grace, and a pre-aborted signal settles the turn
  `not-started` without writing a prompt. Settlement removes the timer and the abort listener.
  <!-- src: packages/ai-runner/src/turn-session.ts:480, packages/ai-runner/src/turn-session.ts:491, packages/ai-runner/src/turn-session.ts:520 · confidence: HIGH -->
- fix(llm-jsonl-importer): an incremental run stamps the file identity after reading a file to EOF
  even when the stored row's identity is `NULL` (pre-migration checkpoint, or a run killed
  mid-file). Before, such a row never armed the identity short-circuit and re-read its whole file on
  every tick — the Dec 2026 history refresh re-read 8.5k JSONL files / 3.3 GB per tick until the
  600s job deadline fired.
  <!-- src: packages/llm-jsonl-importer/src/importer.ts:691, packages/llm-jsonl-importer/src/importer.ts:695 · confidence: HIGH -->
- fix(llm-jsonl-importer): the per-line checkpoint upsert keeps a stored `(source_size,
source_mtime_ms)` instead of overwriting it with `NULL`, so an interrupted line-only write cannot
degrade a row that already had an identity; the post-loop stamp rewrites it whenever the file
changed.
  <!-- src: packages/llm-jsonl-importer/src/jsonl-importer-dao.ts:505 · confidence: HIGH -->
- fix(llm-jsonl-importer): the post-read checkpoint stamps the `(size, mtimeMs)` observed before the
  file was read, not after. A line a live producer appended between the loop reaching EOF and the
  stamp used to be recorded as imported and skipped on every later run; it now changes the identity
  and the next run imports it from the line checkpoint.
  <!-- src: packages/llm-jsonl-importer/src/importer.ts:274 · confidence: HIGH -->

### Changed

- docs(decision): record the operator's `npm deprecate` run for the five retired decision packages
  (0603639e). `docs/PACKAGE_RELEASE.md` now points `ts-laya-mlx` at `>=0.9.1`, which loads its own
  ONNX model, and task 0130 is closed with the publish-run and registry evidence.
  <!-- src: docs/PACKAGE_RELEASE.md:232, docs/PACKAGE_RELEASE.md:241, docs/tasks/0130_document-and-run-npm-deprecation-of-the-five-retired-decisio.md:142 · confidence: HIGH -->

## [0.9.1] - 2026-12-02

### Added

- feat(ai-decision): self-loading `laya-local` provider and side-effect-free maker readiness
  (98aebdf7). `createLayaProvider` accepts `{ modelDir, device?, loadAgent? }` beside `{ agent }`
  and loads the agent lazily from an exported ONNX directory over the vendored laya-ts v0.5.12
  (Apache-2.0, `onnxruntime-node` an optional peer); the built-in resolves `agent` → `modelDir` →
  `LAYA_MODEL_DIR`. `DecisionMakerRegistry.configured()` answers readiness without running a
  factory, `builtins.only` registers only the configured built-ins, and
  `KevServerOptions.onSpawn({ pid, exited })` reports a library-spawned Kev child before readiness.
  <!-- src: packages/ai-decision/src/providers/laya.ts:75, packages/ai-decision/src/providers/laya-loader.ts:54, packages/ai-decision/src/registry.ts:300, packages/ai-decision/src/providers/kev-server.ts:57, packages/ai-decision/src/vendor/laya-ts/PROVENANCE.md:11, packages/ai-decision/package.json:67 · confidence: HIGH -->

### Fixed

- fix(ai-decision): `createTypesafeProvider` rejects a blank, whitespace or control-character
  `apiKey` with a local `DecisionConfigError` (`variable: 'apiKey'`), like clef/gemini/openai.
  Before, the SDK sent it as an empty bearer token, so the decision payload left the process
  before the 403. The hub reports a key-less registered typesafe as `no-backend`.
  <!-- src: packages/ai-decision/src/providers/typesafe.ts:82 · confidence: HIGH -->
- fix(ai-decision): `laya-local` works inside a consumer's single-file bundle (e.g.
  `bun build --target=bun`). The loader imports the vendored laya-ts through the static `#laya-ts`
  subpath import, so the bundler inlines it. Before, a computed relative specifier was left
  unresolved and failed next to the bundle with a raw module error instead of a
  `DecisionConfigError`. `onnxruntime-node` stays an optional runtime peer the bundle cannot carry.
  <!-- src: packages/ai-decision/src/providers/laya-loader.ts:68 · confidence: HIGH -->
- fix(ai-decision): a `laya-local` load superseded by `dispose` neither clobbers the next load nor
  leaks the agent it settles with (5f0583aa).
  <!-- src: packages/ai-decision/src/providers/laya.ts:280 · confidence: HIGH -->

### Other

- docs: wrap-up sync for tasks 0131/0132 (4940c3a4) — the architecture and design surfaces describe
  the vendored laya-ts tree, the self-loading form, `configured()`/`builtins.only` and `onSpawn`.
  <!-- src: docs/03_ARCHITECTURE.md:31, docs/04_DESIGN.md:29, docs/design/kev-server-lifecycle.md:41 · confidence: HIGH -->
- docs(decision): plan the laya-local self-loader and maker readiness (3d111efc) — feature O's two
  tasks, 0131 (vendored laya-ts) and 0132 (readiness + supervisable spawn).
  <!-- src: docs/tasks/0131_self-loading-laya-local-provider-from-an-exported-onnx-model.md:44, docs/tasks/0132_side-effect-free-maker-readiness-configured-only-built-ins-a.md:44 · confidence: HIGH -->

## [0.9.0] - 2026-12-02

### BREAKING CHANGE

The decision plane consolidated into `@gobing-ai/ts-ai-decision` (ADR-043/ADR-044/ADR-045, feature O4).
`@gobing-ai/ts-decision-fm`, `@gobing-ai/ts-laya-mlx`, `@gobing-ai/ts-decision-clef`,
`@gobing-ai/ts-decision-gemini` and `@gobing-ai/ts-decision-openai` are retired from the workspace
(their `0.8.9` releases stay on npm until the O6 deprecation). The workspace goes from 15 to 10 packages.

| Old import / call                                                                                                               | New import / call                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DecisionMaker`, `createDecisionMaker`, `q`, types, errors, validators, `createSampledDriver` from `@gobing-ai/ts-ai-runner`    | same names from `@gobing-ai/ts-ai-decision`                                                                                                                                                                  |
| `DecisionDriver`                                                                                                                | `DecisionProvider` (`DecisionDriver` stays as a deprecated type alias)                                                                                                                                       |
| `createDecisionMaker({ backend: 'typesafe', apiKey })` / `createDecisionMaker()`                                                | `createDecisionMaker({ provider: createTypesafeProvider({ apiKey }) })` — no selector and no implicit default; neither `provider` nor the deprecated `driver` throws `DecisionConfigError` naming `provider` |
| `createTypesafeDriver` / `TypesafeDriverConfig`                                                                                 | `createTypesafeProvider` / `TypesafeProviderOptions` (`createTypesafeDriver` and `TypesafeDriverOptions` stay as deprecated aliases)                                                                         |
| `createAgentDriver` from `@gobing-ai/ts-ai-decision`                                                                            | `createAgentProvider` (deprecated alias kept)                                                                                                                                                                |
| `createFmDriver`, `FmDecisionDriver`, `FmDriverOptions` from `@gobing-ai/ts-decision-fm`                                        | `createFmProvider`, `FmDecisionProvider`, `FmProviderOptions` from `@gobing-ai/ts-ai-decision` (old names stay as deprecated aliases)                                                                        |
| `buildFmSchema` / `FM_INSTRUCTIONS` / `FmSchema`                                                                                | `buildEnumSchema` / `DECISION_INSTRUCTIONS` / `EnumSchema` (aliases dropped)                                                                                                                                 |
| `createLayaDriver` from `@gobing-ai/ts-laya-mlx`                                                                                | `createLayaProvider({ agent })` — a caller-loaded laya-ts agent; no `model` option (the checkpoint fixes it), no MLX bridge                                                                                  |
| `createClefDriver` from `@gobing-ai/ts-decision-clef`                                                                           | `createClefProvider` from `@gobing-ai/ts-ai-decision`; `ClefModel` now includes `clef-omni` (`@cf/cloudflare/clef-omni`)                                                                                     |
| `createGeminiDecisionDriver` from `@gobing-ai/ts-decision-gemini`                                                               | `createGeminiProvider`; provider name `gemini-decision` → `gemini`                                                                                                                                           |
| `createOpenAIDecisionDriver` from `@gobing-ai/ts-decision-openai`                                                               | `createOpenAIProvider`; provider name `openai-luna` → `openai`                                                                                                                                               |
| `new DecisionMakerRegistry({ builtins: { makerOptions, driverOptions } })`                                                      | `new DecisionMakerRegistry({ builtins: { providerOptions, env } })` — one typed options bag per built-in plus an injectable env                                                                              |
| a missing credential reports `DecisionAuthError`                                                                                | `DecisionConfigError` with the missing env variable, still `reason: 'no-backend'`                                                                                                                            |
| a refused connection reports `reason: 'error'`                                                                                  | `DecisionConnectionError` → `reason: 'no-backend'`                                                                                                                                                           |
| `resolveApiKey`, `resolveTypesafeDriver`, `resolveLayaDriver`, `resolveFmDriver`, `resolveBundledLayaDriver`, `DecisionBackend` | removed                                                                                                                                                                                                      |

### Added

- feat(ai-decision): the whole decision plane in one package — `src/contract/` (`DecisionProvider`,
  `DecisionMaker`, errors, validators, sampler core) and `src/providers/` (typesafe, kev-local,
  llm-agent, fm-local, laya-local, clef, gemini, openai), exported from the main barrel.
- feat(ai-decision): `kev-local` — the TypeSafe wire against a caller-run Kev server
  (`http://127.0.0.1:8008`, model `kev-latest`); `createKevProvider`, `KevProviderOptions`.
  <!-- src: packages/ai-decision/src/providers/kev.ts:31 (createKevProvider defaults), :43 (name override); packages/ai-decision/tests/providers/kev.test.ts:40 (request shape) · confidence: HIGH -->
- feat(ai-decision): `BUILTIN_MAKER_NAMES` (eight lazy built-ins in registration order),
  `BuiltinProviderOptions`, `BuiltinMakerOptions`.
- feat(ai-decision): `clef-omni` on the Clef provider.
- feat(ai-decision): `DecisionHub` classifies `DecisionConnectionError` as `no-backend`.

### Changed

- `packages/ai-decision` now depends on `@gobing-ai/ts-infra` for the hosted providers, and on
  `@gobing-ai/ts-ai-runner` only for the coding-agent seam.
  <!-- src: packages/ai-decision/package.json:69 (dependencies), packages/ai-decision/src/providers/llm-agent.ts:27 (the one runner import) · confidence: HIGH -->
- `laya-ts` v0.5.12 field names (`SystemOneResult { model, answers }`, `SystemAnswer` discriminated on
  `type`) are the port target; a recorded fixture pins the mapping.
  <!-- src: packages/ai-decision/src/providers/laya.ts:17-46 (structural shapes), packages/ai-decision/tests/fixtures/laya-ts-v0.5.12-system-one.json (recorded result), tests/providers/laya.test.ts:74 (mapping case) · confidence: HIGH -->
- Upstream versions checked 2026-12-02: `@typesafe-ai/sdk` 0.7.0, `clef`/`clef-flash`/`clef-omni` on
  Workers AI, `gemini-decision-1`, `gpt-6-luna`, Kev 1.0 (`jaredpalmer/kev-0.8b`), laya-ts v0.5.12.
  `@johnhenry/laya`, `onnxruntime` and `@google/genai`/`openai` are **not** dependencies.
  <!-- src: packages/ai-decision/package.json:66-74 (declared dependencies), packages/ai-decision/src/providers/clef.ts:14-20 (clef-omni citation) · confidence: HIGH -->

### Deprecated (operator-run, after 0.9.0 publishes)

- The five retired packages stay installable for pinned consumers until the operator deprecates them on
  npm with a pointer to `@gobing-ai/ts-ai-decision`; the procedure and its preconditions are in
  `docs/PACKAGE_RELEASE.md` § Retiring a package.
  <!-- src: docs/PACKAGE_RELEASE.md:191 (Retiring a package), docs/PACKAGE_RELEASE.md:198 (preconditions), docs/PACKAGE_RELEASE.md:238-248 (one deprecate command per retired package) · confidence: HIGH -->

### Removed

- rem(ai-runner): every decision export (`src/decision/` is gone); `ts-ai-runner` keeps the
  coding-agent seam the `llm-agent` provider samples through.
- rem: `packages/decision-fm`, `packages/laya-mlx`, `packages/decision-clef`,
  `packages/decision-gemini`, `packages/decision-openai`.
- rem(rules): the nine decision-boundaries rules whose subjects were retired; the remaining four are
  re-scoped to the new provider paths.

### Fixed

- `kev-local` start: one `readyTimeoutMs` deadline now bounds the reuse probe **and** every readiness
  poll, and a timeout or child exit aborts the probe already in flight instead of leaving it hanging.
  <!-- src: packages/ai-decision/src/providers/kev-server.ts:108-130 (one controller and stop signal shared by probe and polls), :259-264 (timeout disposes and throws, the poll wait is interruptible), packages/ai-decision/tests/providers/kev-server.test.ts:188 (hung reuse probe), :210 (hung readiness probe) · confidence: HIGH -->

## [0.8.9] - 2026-11-28

### Added

- feat(db): `ResourceLeaseDao` — cross-process resource admission through expiring lease rows
  (`resource_leases`, embedded migration `0015_resource_leases`, indexed on `(resource, expires_at)`).
  `tryAcquire` renews the caller's own live row, reclaims expired rows, then attempts one conditional
  `INSERT … SELECT … WHERE (live count) < max ON CONFLICT DO NOTHING RETURNING *`, so concurrent
  processes never exceed the bound on bun-sqlite or D1 without `BEGIN IMMEDIATE`. `renew`/`release`
  report lease loss and idempotent removal; `releaseByOwner` counts a bulk release; `listLive` hides
  expired rows.
  <!-- src: packages/db/src/resource-lease-dao.ts:103 (tryAcquire), :159 (renew), :175 (release), :186 (releaseByOwner), :201 (listLive); packages/db/src/schema/resource-leases.ts:11 (table); packages/db/src/embedded-migrations.ts:55 (0015_resource_leases); packages/db/tests/resource-lease-dao.test.ts:144 (8 concurrent processes at max 2 admit exactly 2) · confidence: HIGH -->

## [0.8.8] - 2026-11-27

### Fixed

- fix(importer) (4e4d9e30): DeepSeek dsh sessions no longer lose tool calls. An `assistant/message`
  event's `tool-call` content blocks now emit `history_tool_call` rows linked to that message,
  carrying the call id, tool name, an argument digest and an `unknown` status; the dsh mapper
  previously produced message rows only, so the field map did not even carry the tool-call keys.
  <!-- src: packages/llm-jsonl-importer/src/mappers.ts:2247 (assistant content scan), :2250 (history_tool_call entry), :2920 (DSH_FIELD_MAP gains TOOL_CALL_MAPPER_KEYS); packages/llm-jsonl-importer/tests/deepseek-importer.test.ts:316 (v4 tool-call row attributed to deepseek and joined to its assistant message) · confidence: HIGH -->

## [0.8.5] - 2026-11-21

### Fixed

- fix(ai-runner) (87e021fe): a turn whose child emits a malformed frame and exits immediately now
  settles `contract-violation` instead of `not-started`. The exit handler settled as soon as
  `exited` resolved, so the exit event could outrun stdout delivery and drop the frame (hit in CI
  under load); the exit path now drains the stdout pump first, bounded by `TURN_EXIT_DRAIN_MS`
  (1 s) so a grandchild holding stdout open cannot stall settlement.
  <!-- src: packages/ai-runner/src/turn-session.ts:234 (TURN_EXIT_DRAIN_MS), :655 (async onExit), :658 (Promise.race drain); packages/ai-runner/tests/turn-session.test.ts:345 (bad frame arriving with the exit event settles contract-violation) · confidence: HIGH -->

## [0.8.2] - 2026-11-21

### Fixed

- fix(decision) (0068913f): the typesafe driver answers buffered fetch replies again. SDK 0.7.0's
  `bufferResponse` releases the original body and then `parseBody` calls `res.text()`; on Bun a
  reply whose body is already buffered counts as disturbed after that, so every call — success or
  HTTP error — rejected with `TypeError: Body already used`. The fetch seam now re-emits the reply
  bytes as a fresh stream, inside the SDK's attempt so its timeout and abort still apply.
  <!-- src: packages/ai-decision/src/typesafe-driver.ts:121 (streamBackedFetch), :72 (fetch seam wraps config.fetch ?? fetch); packages/ai-decision/tests/typesafe-driver.test.ts:352 (buffered-body regression, success + 401) · confidence: HIGH -->
- fix(decision-fm) (51b112a6): `ModelManagerError error 1008` is now a config error, not a backend
error. modelmanagerd refuses the caller outright (observed ~60–150 ms, no inference) when fm runs
inside a restricted context such as a coding agent's Seatbelt sandbox, while `fm available --model
system` still exits 0; both `count-tokens` and `respond` now raise `DecisionConfigError` naming the
likely cause, so the hub reports `no-backend` and a maker chain advances instead of failing on a
generic backend error.
  <!-- src: packages/decision-fm/src/fm-process.ts:146 (MODEL_SERVICE_DENIED_MARKER), :148 (throwIfModelServiceDenied), :120 (count-tokens site), :181 (respond site); packages/decision-fm/tests/fm-process.test.ts:151 · confidence: HIGH -->

## [0.8.0] - 2026-11-17

### Added

- feat(dual-workflow-engine) (spur task 1381): the state-machine and transition-flow root schemas
  accept an optional, behavior-free `metadata` record (`z.record(z.string(), z.unknown())`) so
  hosts can annotate a workflow (Spur reads `metadata.mcp.expose`) without the engine learning
  their vocabulary. Every other unknown root key still fails `.strict()`.
  <!-- src: packages/dual-workflow-engine/src/schema.ts (StateMachineWorkflowDefSchema, TransitionFlowWorkflowDefSchema metadata); packages/dual-workflow-engine/tests/schema.test.ts ("dialect metadata") · confidence: HIGH -->
- feat(decision): new packages `@gobing-ai/ts-decision-gemini` and `@gobing-ai/ts-decision-openai`
  (tasks 0120, 0121), first published by manual bootstrap.
  <!-- src: packages/decision-gemini/package.json; packages/decision-openai/package.json · confidence: HIGH -->

### Added

- feat(ai-runner) (spur task 1278): the third turn-session driver ships registered — `codex` over
  `codex app-server`, qualified live on 2026-10-24 against `codex-cli 0.164.0` (two serial keyed
  turns on one native thread, a third turn after `thread/resume` from a second process, a
  mid-turn `turn/interrupt`, and a `failed` turn; fixtures under
  `tests/fixtures/turn-drivers/codex`). The driver bootstraps `initialize` → `initialized` →
  `thread/start` inside the handshake and returns the native thread id; `turn/start` responses
  are ACCEPTANCE (they carry the native turn id) and `turn/completed` is the only terminal, with
  `TurnStatus` mapped `completed` → `success` (final `final_answer` text), `failed` → `failure`
  (provider error message), `interrupted` → `failure` so the facade's cancel precedence decides.
  `AGENT_SESSION_CAPABILITY.codex` re-probed: `supportsPersistentStdin` false → **true**,
  `verifiedAgainst` 0.155.1 → 0.164.0.
  <!-- src: packages/ai-runner/src/turn-drivers/codex-app-server.ts:41 (CODEX_TURN_VERIFIED_VERSION), :86 (createCodexTurnSessionDriver), :109 (initialize→thread handshake), :237 (turn/interrupt); packages/ai-runner/src/turn-session.ts:207 (registry entry); packages/ai-runner/src/agents/shims.ts:570 (capability row); tests/fixtures/turn-drivers/codex/README.md (capture provenance) · confidence: HIGH -->
- feat(ai-runner) (spur task 1278): two narrow driver-contract extensions codex needs, both
  optional and backward compatible. `handshake(pull, write)` gives a driver the stdin writer its
  protocol requires (codex cannot start a thread without sending `initialize` first), and
  `encodeTurn`/`encodeCancel` receive a `scope` (`nativeSessionId`, `nativeTurnId`) plus
  `TurnWireEvent.nativeTurnId` on acceptance, so a driver whose every frame must address a native
  thread/turn can encode it without session-scoped module state. claude/pi ignore both.
  <!-- src: packages/ai-runner/src/turn-session.ts:107 (TurnWireScope), :171 (handshake pull+write), :556 (nativeTurnId carried into the outcome), :681 (write wiring in openTurnSessionWithDriver); packages/ai-runner/src/turn-drivers/codex-app-server.ts:109 · confidence: HIGH -->

### Fixed

- fix(ai-runner) (spur task 1278): two contract defects the Spur-side codex adapter probe exposed.
  (1) A NATIVE `interrupted` turn settled `failure` whenever the caller had not requested the
  cancel: `TurnWireTerminal.kind` had no `interrupted`, so the codex decoder collapsed the status
  and only the facade's cancel precedence could ever produce that outcome. The wire kind now
  carries `interrupted` and passes through; a caller-requested cancel still wins.
  (2) A `turn/completed` was attributed to the active turn without checking native identity, so a
  foreign thread's or a stale turn's completion could settle the active turn `success` with the
  foreign native ids. `TurnDecodeContext` now carries the accepted `nativeTurnId` and the session
  `nativeSessionId`, and the codex decoder reports any mismatching completion as a diagnostic.
  <!-- src: packages/ai-runner/src/turn-session.ts:110 (TurnWireTerminal.kind carries interrupted), :150 (TurnDecodeContext native identity), :612 (facade passes native identity into decode); packages/ai-runner/src/turn-drivers/codex-app-server.ts:212 (identity fence), :226 (interrupted mapping); tests/turn-drivers/codex-app-server.test.ts (fence + unsolicited-interrupt cases) · confidence: HIGH -->
- fix(ai-runner) (spur task 1278): the facade's `accepted` promise could never resolve for a
  driver-reported acceptance. `route()` assigned `turn.acceptedAt` itself and then called
  `markAccepted()`, whose idempotence guard (`if (this.acceptedAt !== undefined) return;`) saw the
  field already set and skipped `resolveAccepted` — so `handle.accepted` stayed pending forever
  while the `accepted` EVENT was emitted and the outcome carried `acceptedAt`. `markAccepted()` is
  now the only writer. Found by the Spur-side codex driver test (`await handle.accepted` before a
  cancel), invisible to outcome-only assertions.
  <!-- src: packages/ai-runner/src/turn-session.ts:578 (markAccepted is the single acceptedAt writer), :350 (markAccepted idempotence guard); packages/ai-runner/tests/turn-drivers/codex-app-server.test.ts (cancel-after-acceptance case) · confidence: HIGH -->

## [0.6.4] - 2026-10-24

### Added

- feat(ai-runner) (spur task 1277): the second turn-session driver ships registered — `pi` over
  `pi --mode rpc --no-session` joins `claude` in `TURN_SESSION_DRIVERS`, qualified live on
  2026-10-23 against the repository dependency pi 0.87.1 (two keyed turns settled success in one
  warm process; mid-run abort captured; fixtures under `tests/fixtures/turn-drivers/pi`). The
  protocol self-attributes acceptance: the driver sends each prompt command with the runner turn
  id as its `id`, and pi echoes that id on the `response` — so acceptance is never guessed from
  output records. `agent_settled` (never `agent_end`, which can precede retries) is the only
  completion evidence; a `success: false` prompt response, a `parse` response (framing broke), or
  `agent_settled` with `aborted: true` (1.4.0 shape) settle failure. `qualify()` pins 0.87.1 —
  the PATH binary 1.4.0 speaks the same family (adds `data.disposition` on the prompt response
  and `aborted` on settle; the decoder tolerates both) but is not the warm seam's spawn target,
  so any other version refuses `unqualified-version` and consumers keep the resume/one-shot
  fallback with the named reason. `AGENT_SESSION_CAPABILITY.pi.verifiedAgainst` re-probed and
  bumped 0.87.0 → 0.87.1 (persistent stdin re-verified; resume/session-dir carried from 0.87.0,
  patch-level unchanged).
  <!-- src: packages/ai-runner/src/turn-drivers/pi-rpc.ts:41 (PI_TURN_VERIFIED_VERSION), :60 (createPiTurnSessionDriver); packages/ai-runner/src/turn-session.ts:207 (registry); packages/ai-runner/src/agents/shims.ts:553 (capability row); tests/fixtures/turn-drivers/pi/README.md · confidence: HIGH -->

### Fixed

- fix(ai-runner) (spur task 1277, escalation Q2): a pi `response` with `success: false` arriving
  BEFORE acceptance settled `failure`, violating the facade's uniform pre-acceptance rule (the
  process-exit path already settles `not-started`; `turn-session.ts:436/472/566`). The decoder now
  classifies pre-acceptance rejection as `not-started` (reason carries the pi error); rejection
  after acceptance stays `failure`. The facade terminal mapping honors the wire kind instead of
  collapsing every non-success terminal to `failure`, and the scripted fake driver/agent gained
  the `not-started` kind so consumers can regression-test the contract. Found by the Spur-side
  real-child regression (`packages/app/tests/workflow/pi-warm-work-item.test.ts`) before any
  0.6.3 consumer shipped against it.
  <!-- src: packages/ai-runner/src/turn-drivers/pi-rpc.ts:130 (pre-acceptance rejection → not-started); packages/ai-runner/src/turn-session.ts:553 (wire kind honored); packages/ai-runner/tests/turn-drivers/pi-rpc.test.ts (rejection cases) · confidence: HIGH -->

## [0.6.2] - 2026-10-23

### Fixed

- fix(ai-runner) (spur task 1276): headless antigravity (`agy -p`) dispatches were exiting 0 with
  empty answers on healthy models. Field diagnosis (five failed pipeline review runs, 2026-10-23):
  `--mode accept-edits` alone only covers edit prompts — the jetski sandbox still ran allowed
  commands with workspace-scoped filesystem restrictions (blocking e.g. `~/.gitconfig`, which
  fatals every `git` invocation) and hard-denied any command outside the built-in prefix
  allowlist (e.g. `bun <script>` vs the built-in `bun run`), with no headless way to grant it.
  The shim now passes `--dangerously-skip-permissions` in print mode — the agy CLI's own
  documented remedy for headless automation — widening the 0689 trust policy with operator
  sanction. The flag is scoped to `-p` print dispatches; interactive sessions keep their own
  permission flow. Callers that scope the dispatch (workspace-scoped `--add-dir`, bounded
  timeouts) remain the containment boundary.

## [0.6.1] - 2026-10-22

### Added

- feat(ai-runner) (task 1276): the first real turn-session driver ships registered — `claude` over
  `claude -p --input-format stream-json --output-format stream-json --verbose` is now in
  `TURN_SESSION_DRIVERS`, so `openTurnSession('claude', …)` opens one long-lived process that serves
  successive correlated turns and ends each one with exactly one `result` record. `qualify()`
  accepts only the observed binary version `2.1.308` and refuses any other with
  `unqualified-version` (consumers keep the resume/one-shot fallback). `result.is_error` — never
  `subtype` — decides the terminal, because an API error keeps `subtype: 'success'` with
  `is_error: true`; a process that dies after acceptance with no `result` settles
  `outcome-unknown`, and one that dies before acceptance settles `not-started`, so acceptance is
  never read as success. `TurnSessionDriver.decode` gained an optional `TurnDecodeContext` because
  claude echoes no runner turn id and the facade must stamp the active turn. The
  `AGENT_SESSION_CAPABILITY.claude` row records `verifiedAgainst: '2.1.308'` with the two-turn
  persistent-stdin capture, and the recorded transcripts are under
  `packages/ai-runner/tests/fixtures/turn-drivers/claude`.
  <!-- src: packages/ai-runner/src/turn-drivers/claude-stream-json.ts:47; packages/ai-runner/src/turn-session.ts:178 (TURN_SESSION_DRIVERS), :160 (TurnDecodeContext); packages/ai-runner/src/agents/shims.ts:548 (capability row); docs/design/fleet-task-turn-execution.md §5 · confidence: HIGH -->

## [0.6.0] - 2026-10-22

### Added

- feat(ai-runner) (task 1284): correlated warm-turn session facade — `AiRunner.openTurnSession(agent,
{policy, driver?, binary?, handshakeTimeoutMs?})` opens one long-lived agent session that admits a
single correlated turn at a time. Typed refusals (`unsupported-agent`, `unqualified-version`,
`spawn-failed`, `handshake-failed`) are returned values, never throws. A turn separates acceptance
(`TurnHandle.accepted`) from completion (`TurnHandle.outcome`); outcomes settle exactly once as
`success | failure | interrupted | not-started | outcome-unknown | contract-violation` — process
death before acceptance is `not-started`, after acceptance `outcome-unknown`. `cancel(reason,
{graceMs})` resolves deterministically within `TURN_CANCEL_GRACE_MS` (5s) when the agent ignores
it. `turnSessionPolicyDigest` hashes canonical-JSON policy for consumer-side reuse checks. 0.x
ships the contract only: `TURN_SESSION_DRIVERS` is intentionally empty — real claude/pi/codex
drivers land with recorded qualification evidence. A real-process scripted fake driver is
exported from the new `@gobing-ai/ts-ai-runner/testing` subpath for consumer tests.
  <!-- src: packages/ai-runner/src/turn-session.ts (TurnSessionDriver, openTurnSessionWithDriver); packages/ai-runner/src/ai-runner.ts (openTurnSession); docs/design/fleet-task-turn-execution.md §4–5, ADR-145 · confidence: HIGH -->

## [0.5.33] - 2026-10-21

### Fixed

- fix(ai-decision) (85416122, 7614f636): `@gobing-ai/ts-laya-mlx` is an optional dependency and declares
  `"os": ["darwin"]`, so a non-macOS install of `@gobing-ai/ts-ai-decision` no longer pulls in
  `@johnhenry/backend-mlx` or `koffi`. `laya-local` loads that package on first resolve
  (`resolveBundledLayaDriver()`). A missing module throws `DecisionConfigError` (`LAYA_BACKEND`), and
  `decide` falls back with `reason: 'no-backend'`. macOS installs still receive the package and its
  native stack. Recorded as ADR-041, amending ADR-033.
  <!-- src: packages/ai-decision/src/registry.ts:52 (resolveBundledLayaDriver); packages/ai-decision/package.json:60 (optionalDependencies); packages/laya-mlx/package.json:26 (`os`); docs/00_ADR.md:871 (ADR-041) · confidence: HIGH -->

### Other

- chore(rules) (f7daf327): a `no-static-laya-driver-import-in-ai-decision` rule forbids a `from`-form
  import of `@gobing-ai/ts-laya-mlx` under `packages/ai-decision/src`, holding the ADR-041 boundary as a
  gate rather than a review habit. `includeRequire: false` scopes it to `from`-form imports, so the
  sanctioned dynamic `import()` inside `resolveBundledLayaDriver` stays allowed.
  <!-- src: .spur/rules/typescript/decision-boundaries.yaml:52 (rule id, `includeRequire: false` at :60) · confidence: HIGH -->

- test(ai-runner) (7b0b3d41): the `getGitContextSync` default-executor case builds its own temp repo
  instead of reading `process.cwd()`, which is a detached HEAD in a pull-request checkout — there
  `git branch --show-current` is empty and the function returns `null` by contract, so the case failed on
  every PR build while passing on `main`.
  <!-- src: packages/ai-runner/tests/identity.test.ts:136 (case, temp repo at :142) · confidence: HIGH -->

- test(ai-decision) (7480d296): the real `laya-local` built-in fallback case drops its
  `skipIf(process.platform === 'darwin')` and forces the platform through `driverOptions`, so the real
  factory throws in the client constructor before any worker spawns and the assertion runs on every host —
  the suite drops from 1 skip to 0.
  <!-- src: packages/ai-decision/tests/laya-optional.test.ts:146 · confidence: HIGH -->

- docs(readme) (07a89aff): the setup steps gain the one-time `proto trust .` — proto refuses to load
  `[plugins.tools]` from an untrusted `.prototools`, so without it the `commit-msg` hook cannot resolve
  `cog` and every commit fails; trust is recorded per config path, so a fresh clone or worktree needs its
  own. The `ts-ai-decision` row is corrected to name `ts-laya-mlx` an optional macOS-only dependency
  (ADR-041) rather than a bundled one.
  <!-- src: README.md:90 (`proto trust .` step); README.md:77 (ts-ai-decision row) · confidence: HIGH -->

## [0.5.31] - 2026-10-19

### Added

- feat(rule-engine) (4ce199c1): `hedge-phrases` evaluator — flags uncertainty phrasing in the files a rule
  scopes in, so a claim that hedges ("it may", "presumably") is reported instead of read as evidence.
  Config: `phrases` (required, literal text), `caseSensitive` (default false), `wholeWord`
  (default true, edge-aware so a phrase like `(b) may?` still matches). One finding per file per
  phrase carrying its first matching line, message `uncertainty phrases detected: <phrase>`.
  Shipped as `rules/quality/no-hedged-claims.yaml` **disabled**: hedging is style rather than a
  correctness contract for every consumer, and a runner whose engine predates the evaluator reports
  `Unknown evaluator: hedge-phrases` as an error finding.
  <!-- src: packages/rule-engine/src/evaluators/hedge-phrases-evaluator.ts (evaluate + toPattern), registered at packages/rule-engine/src/host/builtins.ts; rules packages/rule-engine/rules/quality/no-hedged-claims.yaml; README § Built-in Evaluators; tests packages/rule-engine/tests/evaluators/hedge-phrases-evaluator.test.ts -->
  <!-- verification: workspace gate `bun run spur-check` — rule-engine 353 pass / 0 fail including the 8 new evaluator cases, project rules green with the disabled rule excluded from the count. Confidence: HIGH -->

- feat(ai-decision) (1f2c70fd): shadow maker evaluation in the decision hub (ADR-040) — a decision or a
  `DecideOptions` call names one `shadow` maker beside the served `maker`. It is asked on the same Jev
  question without being awaited, so it costs latency only when it is the slower path, and it never
  changes what `decide` returns: its own outcome lands in `shadow` on the result (`maker`, `value`,
  `confidence`, `reason`, `durationMs`, `error?`) — `value` only when the shadow itself answered. A shadow
  is validated like a maker name: an unregistered catalog shadow fails `load`, an unregistered per-call
  shadow throws `UnknownDecisionMakerError` before any backend call.
  <!-- src: packages/ai-decision/src/hub.ts:85 (`ShadowOutcome`), :110 (`shadow` on the result envelope), :324 (catalog shadow validated at `load`), :402 (per-call shadow validated before any ask), :422 (started beside the chain, unawaited); packages/ai-decision/src/types.ts:49 (`DecisionDefinition.shadow`); packages/ai-decision/schemas/decision-catalog.schema.json (shadow field); tests packages/ai-decision/tests/hub.test.ts (shadow cases) -->

- feat(ai-decision) (6db82526): failure fallbacks carry the caught error — results whose reason is
  `no-backend`, `timeout` or `error` gain `error?: DecisionErrorInfo` (a `name` and a `message` truncated
  to 500 characters), so a fallback says what went wrong instead of forcing the caller to re-run the ask.
  A non-`Error` throw maps to name `NonError`, a class-set `name` wins over the constructor name, and no
  stack, cause or request text is recorded. Accepted and `low-confidence` results carry no `error` key.
  <!-- src: packages/ai-decision/src/hub.ts:52 (`DecisionErrorInfo`), :45 (`DECISION_ERROR_MESSAGE_MAX = 500`), :61-67 (`toErrorInfo`), :77 (`error` on `DecisionResultBase`); tests packages/ai-decision/tests/hub.test.ts (failure modes 1-8) -->

### Changed

- feat(ai-decision) (695583d8): maker fallback chains in the decision hub (feature O2, ADR-040) — `maker` on a
  decision, on catalog `defaults` and on `DecideOptions` accepts a name **or** a non-empty ordered
  list of names. The chain advances only on backend failure (`no-backend`/`timeout`/`error`); a
  `low-confidence` answer stops it, and an exhausted chain returns the declared fallback with the
  last failure plus `attempts`. `DecisionDefinition.maker` and `CatalogDefaults.maker` widen to
  `MakerRef` (`string | readonly string[]`), a type-level change for code that reads catalogs
  directly — `describe().maker` stays `string` and gains `makers`. Single-name catalogs produce
  byte-identical results.
  <!-- src: packages/ai-decision/src/hub.ts (toChain, askOne, attempts), packages/ai-decision/src/types.ts (MakerRef), packages/ai-decision/src/schema.ts (MakerRefSchema), schemas/decision-catalog.schema.json (maker oneOf); design docs/design/ai-decision-catalog.md § Maker chains, shadow and diagnostics; tests packages/ai-decision/tests/hub.test.ts (chain cases) -->
  <!-- verification: task 0118 pipeline run — `bun run spur-check` and `bun run build` green, the recorded hub transcript gained only the new chain cases. Confidence: HIGH -->

- feat(ai-decision) (d4ac55c6, 86352578, 4237c41a, 2f0fe9cc): sampled-driver core in ai-runner, `llm-agent` maker, TypeSafe relocation (feature O1)
  — the engine-agnostic sampling half of the `fm` driver (prompt rendering, enum schema, answer parsing,
  frequency estimation) now lives in `@gobing-ai/ts-ai-runner` as `createSampledDriver`;
  `@gobing-ai/ts-decision-fm` is a thin sampler over it with byte-identical answers and exports (pinned by a
  recorded parity fixture), and the new `llm-agent` maker treats any installed coding agent as a decision model
  (k samples per ask in a per-ask scratch directory). **Migration note (Spur):**
  `createDecisionMaker()`'s default `typesafe` backend now requires `@gobing-ai/ts-ai-decision` to be
  installed — its driver and `@typesafe-ai/sdk` 0.7.0 moved there. Prefer
  `driver: createTypesafeDriver(...)` imported from `@gobing-ai/ts-ai-decision`; the backend name keeps working
  for one release through a deprecated dynamic-import bridge (a missing package reports
  `DecisionConfigError` `TYPESAFE_BACKEND` with an install hint) and is removed in the next minor. The SDK's
  Node floor is now 22.
  <!-- src: packages/ai-runner/src/decision/sampled-driver.ts:360 (`createSampledDriver`); packages/ai-decision/src/agent-driver.ts:100 (`createAgentDriver`); packages/ai-decision/src/typesafe-driver.ts:49 (`createTypesafeDriver`); packages/ai-runner/src/decision/decision-maker.ts:141 (`resolveTypesafeDriver`); packages/ai-runner/package.json (SDK dropped), packages/ai-decision/package.json (`@typesafe-ai/sdk` 0.7.0); docs/00_ADR.md ADR-038/ADR-039 (Accepted, built 2026-10-19) -->
  <!-- verification: feature O1 batch `dev-runall --feature O1` (tasks 0114-0116) — `bun run spur-check` 3072 pass / 0 fail with all rules and rule fixtures green, `bun run build` 12/12 packages; parity and e2e transcript artifacts committed. Confidence: HIGH -->

### Fixed

- fix(ai-decision) (2f08d902): time the shadow from its own start — a rejected shadow ask restamped its
  end when the outcome was mapped, so the recorded shadow `durationMs` also covered the mapping hop.
  `shadowStart` is now read once and passed both into the ask and into the failure result.
  <!-- src: packages/ai-decision/src/hub.ts:422 (`const shadowStart = this.now()`), :426 and :434 (the same value reaches the ask and the mapped failure) -->

- fix(ai-runner) (0424d663): the deprecated TypeSafe bridge resolves workspace source — added the
  `@gobing-ai/ts-ai-decision` tsconfig path (ADR-012) so the bridge loads `ai-decision/src/index.ts` like
  the `fm` and `laya` bridges instead of a stale or mid-rebuild `dist/`, with a regression assertion in
  the bridge suite.
  <!-- src: packages/ai-runner/tsconfig.json:5 (`@gobing-ai/ts-ai-decision` path entry); packages/ai-runner/tests/decision/typesafe-bridge.test.ts:53 (`import.meta.resolve` ends at `/ai-decision/src/index.ts`) -->

- fix(laya-mlx) (53a4b9c4): resolve the worker script from an injected env — `workerScript` now falls
  back to `env.LAYA_WORKER_SCRIPT` before the packaged `worker/laya_worker.py`, and a missing script
  surfaces as `DecisionConfigError` (`LAYA_WORKER_SCRIPT`) on the ask instead of an opaque worker exit.
  That is what a bundled host needs: bundling relocates the module, so the packaged default path does not
  resolve.
  <!-- src: packages/laya-mlx/src/worker-client.ts:527-534 (env fallback), :615 (missing script throws before spawn) -->

### Other

- docs (1aa692f5, 7e7e6b27, 6286c4bd, 2fa935a7, 3a97c162, fa8c40bd, cd8e6fe6): README and design notes
  synced with chain, shadow and noul behaviour; ADR-038/ADR-039 recorded; feature-status summaries, O2
  planning and the 0114-0119 evidence and verification records kept in step with the tree.
  <!-- src: packages/ai-decision/README.md:113-131 (maker chains), :160-172 (throw contract), :184-187 (sampled granularity); docs/design/ai-decision-catalog.md:301-315 (unknown-maker and per-step wording); docs/design/llm-agent-decision-backend.md:184-186 (noul rows) -->
- chore (727b966d, 14dd6332, 6795eb09, 1d437e5f): O1/O2 wrap close-outs, formatting and local ignore
  hygiene.
- chore (9b071ea6, 9a8e7a2a, cecb2ed6): project-only Spur tooling — a feature verify pass that exits
  non-zero no longer stamps its `RUNNING` receipt, an explicit `--cmd` reaches the seam path, and the
  receipt confidence contract covers only passes this project drives.
  <!-- src: .spur/scripts/feature-verify.mjs:92 (a non-zero pass throws), :104 (`overrideCmd` used on the seam path); .spur/rules/quality/verify-confidence.yaml -->

## [0.5.30] - 2026-10-18

### Fixed

- fix(ai-runner): pass --auto to headless opencode runs (48dca17c) — the opencode shim now appends `--auto` to every
  `opencode run` argv, so a permission the operator's config declares `ask` is auto-approved instead of being
  auto-rejected mid-run ("this non-interactive run cannot ask the user for permission") and dead-ending the tool
  call; explicitly denied permissions still hold. Covered by a new argv regression test and the opencode row in the
  package README.
  <!-- src: packages/ai-runner/src/agents/shims.ts:266 (`const args = ['run', options.input ?? '', '--auto']` — the flag precedes `-c`/`-m`/`--format`, so it applies to every one-shot argv) and :258 (the probe record behind the change: opencode 2.0.32, fsWrite landed, shell rejected); semantics `Auto-approve permissions that are not explicitly denied` read from the installed CLI, `opencode run --help` → v2.0.32; observed by packages/ai-runner/tests/agents/shims.test.ts:234 (argv with and without continue/model/json) and :255 (`--auto` asserted present unconditionally); docs packages/ai-runner/README.md:503 -->

<!-- verification: 1/1 bullets — one per commit in @gobing-ai/ts-utils-v0.5.29..HEAD, the short hash present exactly
once and the summary the commit's verbatim subject (machine-checked with `git log --oneline` against `grep` over this
section). The single bullet is an API/library claim and carries exactly one anchor comment. Claim 1 (opencode
`--auto`): packages/ai-runner/src/agents/shims.ts:266 builds `['run', input, '--auto']` and pushes `-c`, `-m <model>`
and `--format json` after it, so the flag reaches every `opencode run` argv the shim produces; the commit's own probe
record sits at :258, and the flag's meaning — auto-approve what is not explicitly denied — was read from the
installed tool (`opencode v2.0.32`, `opencode run --help`, resolved on PATH in this session) rather than recalled;
observed by packages/ai-runner/tests/agents/shims.test.ts:234 (both argv shapes, tier 1) and :255 (`--auto`
unconditional); the README row is packages/ai-runner/README.md:503. No test run was performed, because `changelog`
produces text rather than code (dev-operations §8), so the evidence is the cited source anchors, the commit diff and
the installed CLI's help text. Confidence: HIGH — the claim is a single argv construction with a named
implementation line, a test asserting the same flag, and the flag's documented meaning taken from the installed
binary of the exact version the probe used. Assertion coverage: (1) every bullet traced to the commit that produced
it, never paraphrased — exact-subject match, (2) no API/library claim left uncited, (3) the level is validated, not
self-asserted: `spur rule run --file .spur/rules/quality/changelog-verification-confidence.yaml --fail-on warning` →
PASS (1/1 rule) over the uppercase-only enum at `.spur/rules/quality/changelog-verification-confidence.yaml:104`
(mis-cased reported at :111, absent reported at :117), and the same rule FAILED when this record's level was written
in lowercase instead, reporting "declares no confidence level, or spells it as something other than HIGH, MEDIUM or
LOW" (the mutated text is not quoted here, since quoting it would itself be the mis-cased level the rule rejects);
the file was restored byte-identical afterwards (`shasum` unchanged). -->

## [0.5.29] - 2026-10-18

### Added

- feat(dual-workflow-engine): pause after an action and resume mid-sequence (c23c2c56) — an action may return
  `{ ok: true, pause: true }` to suspend immediately after completing; the state-machine snapshot keeps an
  `actionResume` cursor (`phase`, `nextAction`, `transitionIndex`) so the default resume runs only the unexecuted
  suffix, reusing the already-chosen transition instead of re-evaluating its guard; transition-flow and DAG nodes
  settle the completed action before continuing to dependent nodes, and a failed action still outranks a pause
  request.
  <!-- src: packages/dual-workflow-engine/src/types.ts:277 (ActionResult.pause) + src/action-step.ts:137 ('paused' only when `result.ok && result.pause === true`) and :168 (nextAction = index + 1); src/run-lifecycle.ts:26 (ActionResumeCursor) + :414 (persisted as snapshot data.actionResume); src/state-machine.ts:145/:224 (`slice(enterOffset)` / `slice(exitOffset)`) + :197 (exit resume reuses `workflow.transitions[transitionIndex]` without calling firstPassingTransition) + :100 (cursor validation); src/transition-flow.ts:143 and :331/:334; src/dag.ts:454; tests packages/dual-workflow-engine/tests/action-pause.test.ts:23, :57, :91, :108 -->

### Fixed

- fix(llm-jsonl-importer): tolerate torn tails from live session files (fe2acde3) — an unterminated final line, which
  a live agent session exposes while still appending, is treated as a write in progress rather than a parse error;
  the file checkpoint never advances past it, so the record imports on the next run instead of failing the job.
  Unterminated-but-complete records still import, corrupt terminated lines still error, and `readFileStream` now
  yields `ReadStreamLine { text, terminated }` so streaming and fallback branches agree on the last line.
  <!-- src: packages/runtime/src/file-system.ts:10 (ReadStreamLine) + :46 (readFileStream contract) + packages/runtime/src/file-system-node.ts:65/:68 (terminated derived at the final buffer); packages/llm-jsonl-importer/src/importer.ts:307 (`incompleteTail = !terminated`, parse/validation errors suppressed) + :694 (checkpoint = max(terminatedLineNumber, checkpoint, lastWritePhaseLineNumber)) + :912 (splitTerminated drops the phantom trailing ''); tests packages/llm-jsonl-importer/tests/importer.test.ts:1100, :1116, :1134, :1151 -->

<!-- verification: 2/2 bullets — one per commit in @gobing-ai/ts-ai-decision-v0.5.28..HEAD, each short hash
present exactly once, each summary the commit's verbatim subject (machine-checked with `git log --oneline` against
`grep` over this section). Both bullets are API/library claims; each carries exactly one anchor comment, and the
authoritative citations are restated here so this record stands alone. Claim 1 (action pause/resume):
packages/dual-workflow-engine/src/types.ts:277 (ActionResult.pause), src/action-step.ts:137 (paused only when
`result.ok && result.pause === true`) and :168 (nextAction), src/run-lifecycle.ts:26 (ActionResumeCursor) and :414
(persisted as snapshot data.actionResume), src/state-machine.ts:100 (cursor validation), :145/:224 (`slice(enterOffset)`
/ `slice(exitOffset)`), :197 (exit resume reuses the chosen transition without re-running its guard), :175/:247 (pause
cursor writes), src/transition-flow.ts:143 and :331/:334, src/dag.ts:454; observed by
packages/dual-workflow-engine/tests/action-pause.test.ts:23 (repeated pauses), :57 (guard not repeated), :91 (failure
outranks pause), :108 (transition-flow and DAG). Claim 2 (torn tails): packages/runtime/src/file-system.ts:10
(ReadStreamLine) and :46 (readFileStream contract), packages/runtime/src/file-system-node.ts:65/:68 (terminated
derived at the final buffer), packages/llm-jsonl-importer/src/importer.ts:307 (`incompleteTail = !terminated`,
parse/validation errors suppressed), :694 (checkpoint never passes an unterminated line) and :912 (splitTerminated
drops the phantom trailing empty line); observed by packages/llm-jsonl-importer/tests/importer.test.ts:1100 (torn tail
is not an error, checkpoint stays below), :1116 (self-heal on the next run), :1134 (unterminated-but-complete still
imports), :1151 (streaming and fallback agree).
Every anchor was read back from the working tree in this session; no quality gate was run, because `changelog`
produces text rather than code (dev-operations §8), so the evidence here is the cited source anchors and the two
commit diffs, not an executed suite. Confidence: HIGH — both claims are documented contracts with a named
implementation site and a test per behavior, and every anchor resolves. Assertion coverage: (1) every bullet traced
to the commit that produced it, never paraphrased, (2) no API/library claim left uncited, (3) the level is spelled
exactly one of HIGH/MEDIUM/LOW as `.spur/rules/quality/changelog-verification-confidence.yaml` requires. -->

## [0.5.27] - 2026-10-13

### Added

- feat(ai-runner, ai-decision, laya-mlx): disposal seam for process-backed drivers — `DecisionDriver.dispose?()`,
  `DecisionMaker.dispose()`, and `DecisionMakerRegistry.dispose(name?)`; `laya-local` implements it and the
  registry leaves every disposed entry unresolved so a later `resolve` rebuilds a working maker.
- feat: add evidence-citation rule with verdict-plane fixture set (dff3d7c5)

### Fixed

- fix(rule-engine): drop the bare `pass` keyword from the secrets-scanner `password` category. The alternation had
  no left word boundary, so it matched the ecosystem's own PASS verdict vocabulary in doc comments
  (`PASS: \`HIGH\``) and the `bypass`/`compass`substrings in ordinary prose — a hard`--fail-on warning`gate failure indistinguishable from a real leak.`passw[o]rd`, `passwd`and`pwd` still match.
- fix(ai-runner): send an empty string when a decision has no state. The neutral contract allows a `null`
  state, but the SDK drops the field and the API answers `422 state: Field required`, so every fully
  parameterless decision (the hub's `buildState` returns `null` when only `instructions` is declared)
  fell back to the declared value on the `typesafe` backend.
- fix(llm-jsonl-importer): make ledger inserts idempotent on record_hash conflicts (5f343de5)
- fix(decision-clef): send empty-string state instead of null (590e99ec)
- fix(ai-decision): ignore inherited properties when resolving inputs (28d6dc1a)
- fix: terminal queue cancellation and atomic embedded migrations (tasks 0112, 0113) (6afc7115)

### Other

- docs(CHANGELOG.md): add change log (c87717f7)
- docs(CHANGELOG.md): add change log (217d3bdb)
- chore(merge): merge sp/release-clef-1195 (release bump 0.5.26) (ae1698ea)
- docs: file queue-cancellation and migration-atomicity tasks (00a1495c)
- chore(wrap): runall 0112,0113 close-out writes (a87fe4be)
- docs(tasks): updat tasks after verification (4910f9b9)

<!-- verification: 4/4 behavior claims cited to their owning source + 6 executable checks; confidence HIGH — R1 packages/ai-runner/src/decision/typesafe-driver.ts:83 (`state ?? ''`, the same null→'' normalization packages/laya-mlx/src/driver.ts:280 and packages/decision-fm/src/schema.ts:89 already applied; `SystemOneRequest.state` is an EntryType, and the wire drops a null field) + packages/ai-runner/tests/decision/typesafe-driver.test.ts:188 (null AND undefined both reach the wire as '') + packages/ai-decision/tests/hub.test.ts:593 (end to end: hub `buildState` → null → wire body `state === ''`) + live probe `bun -e` against the real backend → null 422 before / answered after; R2 packages/ai-runner/src/decision/types.ts (DecisionDriver.dispose?), packages/ai-runner/src/decision/decision-maker.ts:203 (maker.dispose() never resolves a lazy backend), packages/ai-decision/src/registry.ts:115 (dispose(name?) releases resolved makers only, resets entries, ignores unknown names), packages/laya-mlx/src/driver.ts:268 (forwards to the client) + tests packages/laya-mlx/tests/driver.test.ts:51, packages/laya-mlx/tests/worker-client.test.ts:172 (a real stub worker: the pid is gone after dispose), packages/ai-runner/tests/decision/decision-maker.test.ts:86, packages/ai-decision/tests/registry.test.ts:234; checks run: `bun run spur-check` → exit 0 (Biome 547 files, every package typecheck, 2941 pass / 0 fail across 240 files, 62 pre-check + 3 post-check rules), each new regression test re-run with its fix reverted and observed failing (hub.test.ts 26 pass / 1 fail; the laya disposal test asserts the worker pid), and `spur rule run --file .spur/rules/quality/verify-confidence.yaml` → PASS on `.spur/memory/evidence/decision-backend-hardening-verdict.json` (confidence HIGH) while FAILING on each of six mutations — level absent, level misspelled, MEDIUM without '(operator-acknowledged)', HIGH with a manual-review acceptance row, HIGH with a failing check, and a confidence check disagreeing with the level — each with its expected message; assertion coverage: (1) every behavior claim names the file:line that implements it or the command that produced it, (2) confidence HIGH is recorded and validated by the verify-confidence rule rather than self-asserted, (3) uncertainty-phrase scan over the three commit bodies and this section → 0 hits -->

<!-- verification (second record — scoped to the two bullets above that carry short hashes, appended after the 4/4 record, which predates them): 2/2 release bullets — one per release commit in @gobing-ai/ts-ai-decision-v0.5.25..HEAD, each short hash exactly once, each bullet the commit's verbatim subject; the range's third commit (c87717f7, author Git Sync) is the commit that landed this section, self-referentially excluded. Source citations for the API/library claims the subjects carry: the ledger-idempotency bullet claims SQLite `ON CONFLICT … DO NOTHING` semantics (a conflicting insert is skipped, never an error) — implemented at packages/llm-jsonl-importer/src/jsonl-importer-dao.ts:479 (ledgerInsertOp) and :645 (insertLedger), observed by packages/llm-jsonl-importer/tests/jsonl-importer-dao.test.ts:132 (double insertLedger → 1 row) and :140 (a batch replaying an already-ledgered hash → 1 row, the 2026-10-13 knowledge-kit incident regression); the empty-state bullet claims the Clef wire body never carries null — implemented at packages/decision-clef/src/driver.ts:302 (`state: state ?? ''`, behind the assertJsonSerializable pre-check at :289), observed by packages/decision-clef/tests/driver.test.ts:197. Checks run: `bun test packages/llm-jsonl-importer/tests/jsonl-importer-dao.test.ts packages/decision-clef/tests/driver.test.ts` → 58 pass / 0 fail / 224 expect() calls across 2 files, including the three cited regression tests; `spur rule run --file .spur/rules/quality/changelog-verification-confidence.yaml` → PASS (every CHANGELOG verification record carries a correctly-spelled level). Confidence: HIGH — derivation machine-checked (git log vs grep, each hash exactly once), every API/library claim cited to the file:line that implements it or the test that observes it, and the behavior behind each claim executed in-session with zero failures; assertion coverage: (1) every bullet traced to the commit that produced it, never paraphrased — exact-subject match, (2) no API/library claim left uncited, (3) the confidence level is validated by the changelog-verification-confidence rule rather than self-asserted -->

<!-- verification (third record — the nine bullets appended 2026-10-13 from @gobing-ai/ts-ai-decision-v0.5.26..HEAD, merged into this section instead of a duplicate heading; 5f343de5 was already bullet-listed above and is unchanged): 9/9 — one bullet per release commit, subject verbatim, each short hash exactly once (machine-checked grep over the range; docs/chore bullets carry no API claims). Source citations for the API/library claims the three substantive bullets carry: the evidence-citation bullet claims evidence cells asserting external API/library claims must carry a same-cell citation, scoped to proof-bound verdict artifacts across both planes — implemented at .spur/rules/quality/evidence-citation.yaml:1 (contract), :17 (PROOF-BOUND scope) and :23 (both planes scanned: .spur/run/ + .spur/memory/evidence/), with the verdict-plane fixture set .spur/rules/fixtures/evidence-citation/ (3 should-fire + 6 should-pass) planned by the shared planner at scripts/verify-rule-fixtures.ts:338; the inherited-properties bullet claims prototype-inherited input keys no longer satisfy parameters — implemented at packages/ai-decision/src/params.ts:72 (`Object.hasOwn(input, param.name)` replacing `param.name in input`), observed by packages/ai-decision/tests/params.test.ts:80 (constructor/valueOf rejected) and :92 (Object.create-inherited `feature` hits the required-parameter error until shadowed as own); the terminal-cancellation bullet claims cancel() refuses settled attempts and a cancelled dispatch wins over handler error/timeout — implemented at packages/infra/src/job-queue/db-job-queue.ts:208 (`if (attempt === undefined || attempt.state.settled) return false`) and :363 (cancelled branch checked before error/timeout, failing the job without retry), observed by packages/infra/tests/job-queue/lease-consumer.test.ts:375 (task-0112 describe block, AC1 at :385 — a rejecting handler cannot send an accepted cancellation back to pending) and :175 (cancellation settles without retry; cancel of an unknown job returns false); the atomic-migrations bullet claims each embedded migration commits its SQL statements + journal INSERT through one adapter.batch transaction — implemented at packages/db/src/migrate.ts:105 (`await adapter.batch(ops)`, contract comment at :63 — a single SQLite transaction, atomic per migration), observed by packages/db/tests/migrate.test.ts:294 (mid-SQL failure through the real batch rolls back the whole migration) and :330 (journal INSERT rolls back atomically). Checks run: `bun test packages/ai-decision/tests/params.test.ts packages/db/tests/migrate.test.ts packages/infra/tests/job-queue/lease-consumer.test.ts` → 46 pass / 0 fail / 179 expect() calls across 3 files, including every cited regression test; `bun run verify-rule-fixtures` → PASS 41/41 pairs across 5 sets, evidence-citation 9 (fire 3, pass 6); `spur rule run --file .spur/rules/quality/changelog-verification-confidence.yaml` → PASS (every CHANGELOG verification record, this one included, declares a correctly-spelled level). Confidence: HIGH — derivation machine-checked, every API/library claim cited to the file:line that implements it or the test that observes it, and every cited behavior executed in-session with zero failures; assertion coverage: (1) every bullet traced to the commit that produced it, never paraphrased — exact-subject match, (2) no API/library claim left uncited, (3) the confidence level is validated by the changelog-verification-confidence rule rather than self-asserted -->

## [0.5.23] - 2026-10-12

### Added

- feat(ai-runner,ai-decision,laya-mlx): add a disposal seam for process-backed drivers (a8ce0ba8)
- feat(rule-engine): assert project rule fixtures through the real evaluators (f2960cb8)

### Fixed

- fix(ai-runner): send an empty state for a parameterless decision (56347561)
- fix(infra): roll log files over by expanded date tokens (8c82c6ac)
- fix(rule-engine): bound strict glob suffix matching at a path boundary (19ccc34e)
- fix(build): repair emitted ESM specifiers without rewriting program text (a9d8e227)
- fix(ai-decision): validate every resolved maker's answers at the hub boundary (b7731849)
- fix(rule-engine,build): close the 0109/0110/0111 follow-ups and migrate the feature-verify port (21c97ab7)

### Other

- test(ai-decision,laya-mlx): pin the empty-state wire mapping and the worker exit on dispose (fb961288)
- docs(changelog): add the unreleased verification record with its confidence level (36189412)
- docs(features,tasks): plan the fixture, build-repair and hub-validation work (bfd79de6)
- docs(tasks): record 0109 completion evidence (434f464c)
- docs(adr,architecture,design): sync after the fixture, build-repair and hub-validation batch (a93417ec)

<!-- verification: 13/13 bullets — one per commit in @gobing-ai/ts-utils-v0.5.22..HEAD, each short hash exactly once, each bullet the commit's verbatim subject; confidence HIGH — provenance claim only: this section asserts nothing about behavior beyond the subjects the commits themselves carry, so the level covers derivation and not the behavior behind it (that is recorded per commit, e.g. the empty-state fix's behavior record at CHANGELOG.md:24). Evidence: `git log --format='%h%x09%s' @gobing-ai/ts-utils-v0.5.22..HEAD` → 13 rows, matched one-by-one against CHANGELOG.md:26-48 by `grep -qF -- "- <subject> (<hash>)"` (no MISMATCH for any of the 13) and `grep -cF "(<hash>)"` = 1 per hash (no DUP/MISS), totals `commits=13 bullets=13`; insertion position follows commit 0e73eda3 (`git show 0e73eda3 -- CHANGELOG.md`, +13 lines, section placed between `## [Unreleased]` and the then-newest release heading), the same slot CHANGELOG.md:26 now holds between `## [Unreleased]` (CHANGELOG.md:9) and `## [0.5.22]` (CHANGELOG.md:52); assertion coverage: (1) every bullet traced to the commit that produced it, never paraphrased — checked by exact-subject match rather than by eye, (2) confidence level HIGH recorded and scoped to what was verified: the claim is derivation-from-`git log`, machine-checked; the per-commit behavior the bullets name is verified by each commit's own record (CHANGELOG.md:24 for 56347561, CHANGELOG.md:35 for its bullet here) and neither re-verified nor inflated here, (3) uncertainty-phrase scan over this section → 0 hits -->

## [0.5.22] - 2026-10-11

### Added

- feat(laya-mlx): selectable MLX core (mlx-python | mlx-native | auto) and model checkpoint (f723e47c)

### Fixed

- fix(ai-decision): fallback to description when instructions are empty and forward env to laya driver (3539aa1b)
- fix(laya-mlx): resolve python interpreter, sanitize choice questions, and normalize probability mass (50a5e90f)

<!-- verification: 10/10 behavior claims cited + 1 unit-run claim; confidence HIGH — f723e47c→packages/laya-mlx/src/driver.ts:54 (resolveLayaCore: explicit `core` → injected `env.LAYA_CORE` → `'mlx-python'`; an unknown core throws DecisionConfigError rather than defaulting) + packages/laya-mlx/tests/core-selection.test.ts:70/:75/:80, driver.ts:70/:87 (AutoLayaClient probes `mlx-native` on the first ask; a DecisionConfigError load failure falls back to LayaWorkerClient for the client's lifetime) + core-selection.test.ts:193/:206/:220, packages/laya-mlx/src/native-client.ts:82-87 (target = modelPath → env.LAYA_MODEL_PATH → modelId → env.LAYA_MODEL_ID → DEFAULT_LAYA_MODEL_ID) + packages/laya-mlx/src/worker-client.ts:135 (shared default convaiinnovations/laya-multilingual) + :526 (same precedence on the Python core) + core-selection.test.ts:107/:117 and :239 (identical neutral answers on both cores), native-client.ts:69-74 (cacheDir/LAYA_CACHE_DIR) and :76-80 (dtype bfloat16) throw DecisionConfigError instead of being silently ignored + core-selection.test.ts:141/:220, packages/laya-mlx/package.json optionalDependencies (@johnhenry/backend-mlx 0.5.0) + native-client.ts:46-49 (dynamic import keeps libmlxc out of the module graph when the Python core is used) + core-selection.test.ts:94, 3539aa1b→packages/ai-decision/src/params.ts:124-128 (blank or whitespace-only instructions fall back to decision.description), packages/ai-decision/src/registry.ts:43-50 (makerOptions.env reaches the laya driver when the driver declares none), 50a5e90f→packages/laya-mlx/src/worker-client.ts:467-490 (explicit pythonPath → env.LAYA_PYTHON → candidate discovery → 'python3') + packages/laya-mlx/tests/prerequisites-and-taxonomy.test.ts:75 and artifact-resolution.test.ts:96 (option and env precedence), packages/laya-mlx/worker/laya_worker.py:156-168 (a choice question's `labels` key is dropped before agent.predict) + packages/laya-mlx/tests/worker-protocol.test.ts (spawns that worker on choice questions carrying `labels`), packages/laya-mlx/src/driver.ts:129 (normalizeDistribution) with call sites :192 and :235 (probabilities rescaled to sum 1.0 when the deviation exceeds 1e-6); third-party API/library citations, read from the installed artifacts rather than recall — @johnhenry/laya@0.3.2 declares load(modelIdOrPath, opts?) at packages/laya-mlx/node_modules/@johnhenry/laya/dist/load.d.ts:40, with the keys the native client passes at :13 (backend), :15 (dtype), :18 (revision), :19 (token) and :27 (warn), plus batchSize inherited from AgentOptions at dist/agent.d.ts:17, and LayaAgent.predict/dispose at dist/agent.d.ts:58 and :74; @johnhenry/backend-mlx is an optional peer of @johnhenry/laya (node_modules/@johnhenry/laya/package.json:72 with peerDependenciesMeta :76-78) and an optionalDependency of packages/laya-mlx/package.json:59-60; the shared default checkpoint convaiinnovations/laya-multilingual is the vendored runtime's own documented multilingual base (vendors/laya-mlx/README.md:84); the choice-question label sanitize targets the installed Python runtime laya_mlx 0.4.0 (uv tool site-packages, laya_mlx-0.4.0.dist-info/METADATA), whose laya_mlx/agent.py:234-236 raises 'labels is only supported for noul questions', while the vendored copy is 0.1.0 (vendors/laya-mlx/pyproject.toml:7) and ignores the extra key; checks run: bun test packages/laya-mlx/tests packages/ai-decision/tests → 165 pass, 0 fail, 555 expect() calls, 14 files; bun -e probes → mapWorkerAnswer with probabilities {a:0.6,b:0.3} → {a:0.6666666666666667,b:0.33333333333333337} summing 1.000000, renderQuestion with instructions '   ' and a description → 'Fallback description' while a templated instruction still rendered 'Real given', DecisionMakerRegistry laya-local with makerOptions.env LAYA_PYTHON=/nonexistent/probe-python-xyz → DecisionConfigError naming variable LAYA_PYTHON and 'Python interpreter /nonexistent/probe-python-xyz is missing or not executable' (worker-client.ts:617), resolvePythonPath with an injected FileSystem → cwd .venv candidate and vendors candidate returned as-is, 'python3' when no candidate exists; spur rule run --file .spur/rules/quality/verify-confidence.yaml --fail-on warning → 1 rule passed; unit-run addendum over the same unreleased version (this session), claim 11 → packages/laya-mlx/tests/native-client.test.ts:25 (spyOn on the @johnhenry/laya namespace, reverted by mock.restore() at :20, reaching the default loader at packages/laya-mlx/src/native-client.ts:46-49) proves that loader forwards convaiinnovations/laya-multilingual and {backend:'mlx',dtype:'f16',batchSize:4}: bun test packages/laya-mlx/tests/native-client.test.ts → 1 pass, 0 fail; that file's coverage rose from 89/92 lines and 14/16 functions to 91/91 lines and 16/17 functions (bun --coverage lcov); two comment-only JSDoc restorations for the every-export-has-tsdoc gate (packages/laya-mlx/src/native-client.ts:52-57, packages/laya-mlx/src/worker-client.ts:493-497) carry no behavior claim; bun run spur-check → biome 547 files clean, 62 pre-check rules pass, 2935 pass / 0 fail / 8678 expect() calls / 240 files, 3 post-check rules pass including coverage-gate, exit 0; uv-tool python -c probe → laya_mlx 0.4.0 Agent._to_internal accepted a choice question without labels and raised ValueError 'labels is only supported for noul questions' with labels present; assertion coverage: (1) API/library source citations — every behavior claim names its owning source as file:line, so no claim rests on recall: first-party behavior cites the project file that implements it, and every third-party API claim cites the installed declaration or runtime that defines it (path:line plus the installed version), never documentation memory of it, (2) confidence HIGH, recorded above, (3) uncertainty-phrase scan over this section and all three commit bodies → 0 hits for possibly, probably, perhaps, maybe, might, seems, appears, assume, likely, unclear -->

## [0.5.21] - 2026-10-09

### Added

- feat(rules): require acknowledgement for a non-HIGH confidence level (ddef60cd)
- feat(rules): make the confidence level earn itself (3df097e3)
- feat(decision-clef): add hosted Clef DecisionDriver package (cedb2fed)
- feat(rules): verify the verify-verdict confidence level (f5c9f0fb)

### Fixed

- fix(decision-clef): redact request identifiers and harden the strict JSON gate (5dbc0e83)

### Other

- test(decision-clef): read the **proto** answer via its own property descriptor (c9a2ffe5)
- docs(tasks): file 0109 to verify the project rule fixtures (0a4a508a)
- docs(0108): re-issue the verification record after the rebase (c1bc2e9f)

<!-- verification: 6/6 behavior claims cited; confidence HIGH — ddef60cd→.spur/rules/quality/verify-confidence.yaml:126 (a MEDIUM/LOW level must carry a confidence check with '(operator-acknowledged)'; fixtures 0107 no check and 0108 check-without-marker are both rejected), 3df097e3→verify-confidence.yaml:135 (HIGH rejected when any check is not pass) + :141 (a non-n/a acceptance row resting on manual-review is rejected) — fixtures 0103/0106, cedb2fed→packages/decision-clef/src/driver.ts:185 (createClefDriver, exported at src/index.ts:2) + .spur/rules/typescript/decision-boundaries.yaml:11, f5c9f0fb→verify-confidence.yaml:70 (evidenceType vocabulary runs on every artifact, proof-bound or not; fixture 0105 rejects test+static, 0205 accepts static-ref+test) + :99 (a proof-bound verdict must carry HIGH, MEDIUM or LOW; fixtures 0101 absent level and 0102 'high' are rejected), 5dbc0e83→driver.ts:71 (accessor properties rejected before transport), :81 (symbol or hidden array keys), :168 (Retry-After accepts only a finite millisecond conversion and weekday-form dates), :231 and :250 (request identifiers dropped from error text), :381 (prototype-less answer map), c9a2ffe5→packages/decision-clef/tests/driver.test.ts:315 (own-property-descriptor read of the __proto__ answer); checks run: bun test packages/decision-clef/tests/driver.test.ts → 34 pass, 0 fail; the fixture reproduction in .spur/rules/fixtures/verify-confidence/README.md → 8 of 8 should-fire fixtures exit 1 naming their own reason and should-pass exits 0 silent; spur rule run on verify-confidence.yaml → 1 rule passed; assertion coverage: (1) API/library source citations — every behavior claim names its owning source as file:line, so no claim rests on recall, (2) confidence HIGH, recorded above, (3) uncertainty-phrase scan over this section and both commit bodies → 0 hits for possibly, probably, perhaps, maybe, might, seems, appears, assume, likely, unclear -->

## [0.5.19] - 2026-10-08

### Fixed

- fix(llm-jsonl-importer): hash full tool-call args and attach pi tool durations (2cc0b158)

<!-- verification: 2/2 claims cited; confidence HIGH — 2cc0b158→packages/llm-jsonl-importer/src/redaction.ts:55 (applyRules substring pass over string leaves; >80-char and [A-Za-z0-9_-]{20,} collapses removed from mappers redactArgs), 2cc0b158→packages/llm-jsonl-importer/src/importer.ts:535 (omp||pi result timing; wallTimeMs chain in mappers.ts:1657; native bounds persisted importer.ts:185-194) -->

## [0.5.18] - 2026-10-07

### Added

- feat(dual-workflow-engine): completion-driven DAG admission, wave-drain finalization, and persisted recovery state (fb917c23)
- feat(ai-runner): reject unnormalized decision answer distributions (553bcc75)

### Fixed

- fix(dual-workflow-engine): harden fork-join ownership, fail-fast and branch resume (9d56aa83)
- fix(utils): normalize invalid dates to null in toMs (0a0a3ae3)
- fix(infra): remove caller abort listeners after execution settles (75ef708a)
- fix(infra): settle async once handlers and gate duplicate registration (97bb07f6)

### Other

- chore(corpus): mark feature C3 done; record wrap learnings and metrics (d7dac7e7)
- docs: sync dual-workflow-engine docs for completion-driven DAG admission and ledger-based recovery (feature C3) (e5db5d82)
- docs(tasks): record 0107 solution map for unnormalized distribution rejection (3072d79b)
- test(decision): pin unnormalized score-mass fallback across validator, runner and hub (d88a13e8)
- docs(tasks): record fork-join re-audit for tasks 0092-0098 (8e8e3d4d)
- test(ai-runner): probe under-side mass tolerance boundary; drop follow-up 0108 (b285374e)
- docs(tasks): add C3 DAG tasks 0103-0105 with ready refinement (22af2df9)
- docs(reviews): record packages review with fixes and filed tasks (8456acea)

<!-- verification: 6/6 API claims cited; confidence HIGH — fb917c23→packages/dual-workflow-engine/src/dag.ts:476 (admit), 9d56aa83→packages/dual-workflow-engine/src/persistence.ts:508 (commitJoin), 553bcc75→packages/ai-runner/src/decision/validation.ts:5 (1e-6 tolerance), 0a0a3ae3→packages/utils/src/date.ts:7 (toMs), 75ef708a→packages/infra/src/execution-policy.ts:149 (removeEventListener), 97bb07f6→packages/infra/src/event-bus/event-bus.ts:51 (once) -->

## [0.5.17] - 2026-10-07

### Added

- **Per-state display metadata in `@gobing-ai/ts-dual-workflow-engine` (task 1103).** State-machine states accept an optional, behavior-free `display` object — `{ phase, phaseTitle?, title?, show?: 'plan' | 'on-entry' }` — for plan/UI generators reading the workflow definition (`packages/dual-workflow-engine/src/types.ts`). `StateDisplaySchema` (`.strict()`) joins the state object, so unknown display sub-keys, empty labels and invalid `show` values fail definition load with a `WorkflowValidationError` naming the state's `display` field (`packages/dual-workflow-engine/src/schema.ts`); the packaged `schemas/state-machine-workflow.schema.json` declares the same shape with `additionalProperties: false`. The engine never branches on `display` at run time — a definition without it parses to the identical object as before, and runs with and without annotations visit the same states and emit the same events. ADR-036.

## [0.5.16] - 2026-10-05

### Added

- **Fresh-run start state in `@gobing-ai/ts-dual-workflow-engine` (feature C, task 0102).** `WorkflowRunOptions.startState` begins a **fresh** run at a declared state/node — no snapshot load, `resumeMode` unset, `transitionsTaken` 0, and the start state's on-enter/node action executes — instead of the definition's `initialState` / `initialNode` (`packages/dual-workflow-engine/src/types.ts`). Per-state opt-in `startable: boolean` joins `StateDef` / `FlowNodeDef` and their `.strict()` schemas (`packages/dual-workflow-engine/src/schema.ts`). `WorkflowService.run` validates before the run row is created and refuses an undeclared, terminal, failure, non-`startable` or `kind: 'dag'` target with `FSMError` (`packages/dual-workflow-engine/src/service.ts`). Both drivers thread the start point through a parameter distinct from `resumeFromState` / `resumeFromNode`, so `skip-enter` / `rerun-enter` resume semantics are untouched and omitting `startState` is unchanged behavior. ADR-035.

## [0.5.13] - 2026-10-03

### Added

- **New package `@gobing-ai/ts-ai-decision` — declarative decision catalogs, maker registry, and fallback-guaranteed decision hub (feature N).** `packages/ai-decision/package.json:2` adds the package to the workspace with one-way dependencies on ts-ai-runner / ts-decision-fm / ts-laya-mlx / ts-runtime. YAML catalogs load into typed decision definitions (`packages/ai-decision/src/catalog.ts`) validated by the shipped JSON Schema plus its zod mirror (`packages/ai-decision/schemas/decision-catalog.schema.json`); parameters resolve declared defaults and reject unknown, missing or mistyped input (`packages/ai-decision/src/params.ts`); `DecisionMakerRegistry` registers built-in (`typesafe`, `fm-local`, `laya-local`) and consumer makers by name (`packages/ai-decision/src/registry.ts:28`, built-ins at `:38`). `DecisionHub` (`packages/ai-decision/src/hub.ts`) serves discovery (`list` `:226`, `describe` `:236`) and a `decide` (`:261`) that always returns a typed answer — model when confident, the declared fallback on backend error, timeout or low confidence — while caller mistakes throw before reaching a backend. Covers tasks 0089, 0090, 0091. (`a8e52ec4`)
- **Resolvable schema specifiers in `@gobing-ai/ts-rule-engine`.** `packages/rule-engine/package.json:32` adds `./schemas/*` and `./package.json` export entries so the documented `$schema` package specifier resolves through standard resolvers — editors and Node `require.resolve` — not only Bun's `package.json` sideload (`packages/rule-engine/tests/config/loader.test.ts:181`). Reproduced locally: Node 26.10.0 raises `ERR_PACKAGE_PATH_NOT_EXPORTED` for an unexported `./package.json`, while Bun 1.3.14 resolves it. (`f1befec7`)
- **Planning corpus for feature N.** ADR-033 amendment, `docs/design/ai-decision-catalog.md`, the feature satellite and three decomposed tasks (0089 catalog load + package scaffold, 0090 hub with fallback-guaranteed decide, 0091 registry by name). (`43583453`)

### Fixed

- **Capability parser edge cases in `@gobing-ai/ts-llm-jsonl-importer`.** `parseLiteralReadTargets` now collects only `SKILL.md` paths in the `-n` print form (`packages/llm-jsonl-importer/src/capability.ts:286`), and `extractNestedExecCommandLiterals` matches a statement boundary before optional trailing whitespace instead of swallowing the whitespace inside the boundary itself (`packages/llm-jsonl-importer/src/capability.ts:345`). The add-capability migration is documented and the validate/match/parse surface is covered by a dedicated test file. (`d2417fd0`)
- **Feature-verification receipts register at their durable evidence path.** The run artifact row records `.spur/memory/evidence/<runId>-feature-verification.json` (`.spur/scripts/feature-verify.mjs:171`) instead of the legacy `.spur/run/` scratch location, so the completion check no longer rejects every feature advance with `receipt ... is not registered as an artifact`. (`0356072d`)

### Changed

- **Feature-N task records refreshed after verification**, with the verified checkboxes, solution references and evidence links settled back into the task corpus. (`9dde0cb8`)
- **Feature N lifecycle closed to done and derived docs synced** — `docs/05_FEATURES.md` and `docs/features/INDEX.md` now carry the shipped satellite. (`facf9edc`)

## [0.5.12] - 2026-10-03

### Added

- **History capability contract (`@gobing-ai/ts-llm-jsonl-importer`, schema 0.5.12).** Classified history capability usage for commands/subagents/skills across native and converted agent sources: new `capability` module with `CapabilityOrigin`, independent `capability_kind` / `evidence_kind` / `invocation_id` / `origin_identity` columns, per-occurrence ordinals for duplicate codex wrappers, error-status propagation for codex `function_call_output` with non-zero `exit_code`/`is_error`, and pre-write origin validation (malformed origins raise `HistoryImportError` before table creation).

### Fixed

- **Quoted-signature exclusion (task 1028 R6/AC6).** Quoted example blocks (fenced or unfenced) no longer fabricate `status='ok'` load rows: leading-position anchored exclusion shared across the claude/pi/omp/codex seams, marker-line-tolerant codex anchoring, and CommonMark fence-length matching (a 4-backtick outer fence is no longer closed by an inner ``` example fence). Real-injection controls (wrapper after closed fence, marker-only texts, envelopes after blank lines) still extract. 374 tests green.

## [0.5.10] - 2026-09-27

### Other

- **Feature M scaffold + task 0088 intake — `@gobing-ai/ts-browser-automation`.** Added a feature M satellite covering a portable Playwright browser-session package (headed login + headless profile reuse) and the first intake task, `0088 build reusable playwright browser profile sessions`, which designs and ships the new package with typed `persistent-context` / `page` exports. Docs-only in this release: PRD v1.1.0 / ROADMAP Phase 2 + the feature satellite and the task requirement file. No runtime code, no public API change. `cc59b2f5`, `7ff07e70`.

## [0.5.8] - 2026-09-26

### Fixed

- **`@gobing-ai/ts-infra`: Windows bootstrap failure + masked startup errors.** Three defects found via the spur `windows-serve-smoke` CI job (Bun 1.3.14, windows-latest): (1) `parentDir` in `event-bus/file-observer.ts` scanned only `/`, so Windows paths resolved to parent `'.'` and `attachFileObserver` mkdir'd the process cwd — which Bun on Windows rejects with `EEXIST` for `mkdirSync('.', { recursive: true })`; it now honors `\` separators when present. (2) The Node subpath's default `fileObserverWriter.ensureDir` propagates `EEXIST` despite the ensureDir contract (an existing directory is success) — it now tolerates `EEXIST` explicitly. (3) `runApplication`'s catch teardown dereferenced `state.pluginHost` before assignment, replacing any pre-host startup failure with `TypeError: undefined is not an object (evaluating 'state.pluginHost.stopAll')` and hiding the original error entirely; both teardown calls are optional-chained. Regression tests cover the Windows path split and the original-error rethrow. `c77d392a`.

## [0.5.7] - 2026-09-25

### Added

- **`@gobing-ai/ts-dual-workflow-engine`: terminal reason plumbing.** `finalizeRun` accepts an optional opaque reason persisted to the new nullable `runs.terminal_reason` column (schema-sql `CREATE` + guarded `ALTER`); `interruptRun` mirrors its reason into `terminal_reason` and `claimRunOwnership` clears it on resume. `RunLifecycle` `done`/`fail`/`pause` forward the reason (with `fail` defaulting to `'failed'`), and state-machine transitions accept a declared `terminalReason` that overrides the built-in `terminal:<id>` string when their edge closes the run. The engine stays enum-agnostic — consumers own classification. `fabfad09`.

### Other

- **Merge `feat/engine-terminal-reason` into `main`.** `--no-ff` merge landing the terminal-reason plumbing; local + remote branch deleted. `b4ba0a38`.

## [0.5.5] - 2026-09-23

### Fixed

- **`@gobing-ai/ts-dual-workflow-engine`: shell actions/guards hardened against template injection (task 0086 R2/R3/C1).** Shared spawn helper for actions and guards; shell-form commands run via `sh -c` with template-derived values bound as `${__WF_<n>}` environment entries instead of being spliced into the command line, and persisted options keep the binding form (never the raw value); argv form runs the program directly with no shell. Shell guards resolve templates the same way. `timeout` is a validated optional shell option (positive milliseconds); expiry maps to an action error and, on guards, `passed: false` with `report.timedOut`. Persisted shell options are stripped of the internal env-binding key before `saveActionStart`.
- **`@gobing-ai/ts-dual-workflow-engine`: owner-fenced `finalizeRun` closes the stale-owner race (task 0086 R8, ADR-025 addendum).** `finalizeRun` accepts an optional `{ ownerAttempt }` fence; DB and memory adapters return `false` when ownership was lost, `RunLifecycle` emits `workflow.run.stale_owner` and throws `WorkflowResumeError` instead of finalizing over the new owner.
- **`@gobing-ai/ts-decision-fm`: fm argv hardened and deadline-carrying (task 0086 R4/R12).** Instructions ride in `--instructions=<value>` and the prompt travels after a `--` separator, so flag-like or newline-bearing content is never reparsed; the availability probe and count-tokens calls carry `requestTimeoutMs` and map expiry to `DecisionTimeoutError`; the respond timeout message drops the argv (user content) and names only the deadline.
- **`@gobing-ai/ts-ai-runner`: honest driver resolution errors, `--` separator, sessionId validation (task 0086 R4/R9/R15).** Only failed imports/missing exports of driver packages map to install-hint config errors — construction errors from `createFmDriver`/`createLayaDriver` now propagate unchanged; the fm shim pins prompt input after `--`; fm session ids are validated before any path is built.
- **`@gobing-ai/ts-db` + `@gobing-ai/ts-infra`: lease-exhaustion accounting and gated queue events (task 0086 R6/R7/R10).** `claimReady` counts a lost-lease reclaim as an attempt (CASE on the pre-update row), fails jobs whose next attempt would exceed `maxRetries` with `lease expired: attempts exhausted`, and `resetStuckJobs` applies the same rule to legacy token-less rows; the consumer claims only what can start (honouring `stop()` mid-cycle) and gates completion/failure/retry metrics and events on the fenced write actually applying.
- **`@gobing-ai/ts-llm-jsonl-importer`: redaction covers vendor token shapes and secret keys without corrupting analytics (task 0086 R5).** New `api-key`/`github-token` patterns (`ghp_/ghu_/…`, `github_pat_…`, Stripe-style `sk_live_…`) verified against positives and near-miss negatives (`pk_customer_orders_id`, `tokens_used` stay untouched); secret-valued keys (`api_key`, `client_secret`, `authorization`, …) redact anchored, so `token_count`/`max_tokens` survive.
- **`@gobing-ai/ts-runtime`: streaming output decodes split UTF-8; empty span dropped (task 0086 R13/R14).** `onOutput` chunks decode with one stream-mode `TextDecoder` per stream and a final flush, so multi-byte characters split across writes no longer become U+FFFD; the fire-and-forget `process.runStreaming` lifetime span is removed.
- **`@gobing-ai/ts-infra`: bounded API errors (task 0086 R17).** Timeout errors report the sanitized URL (no query strings); non-2xx bodies stored on `APIError` are truncated at 4096 chars.
- **`@gobing-ai/ts-rule-engine`: fixer containment resolves symlinks (task 0086 R16).** `isInsideWorkdir` resolves through the nearest existing ancestor's real path, so a missing file behind a symlinked parent can no longer be written outside the workdir, while legitimate dot-prefixed sibling names (`..foo/a.ts`) are no longer falsely deferred.
- **`@gobing-ai/ts-dual-workflow-engine`: shell form-selection hardening (task 0087 R1/R2/R5).** A defined non-array `args` on a shell action fails closed with a validation error instead of silently downgrading to shell form; authored command text containing the reserved `${__WF_n}` placeholder namespace without a prior binding pass is rejected; guards and transition conditions resolve `${env.X}` against the same allowed-env map as actions.
- **`@gobing-ai/ts-rule-engine`: fixer containment fails closed without `realPath` (task 0087 R3).** An injected `FileSystem` lacking symlink resolution now refuses fixes rather than degrading the containment proof.
- **`@gobing-ai/ts-llm-jsonl-importer`: wider secret-key anchors (task 0087 R4).** `api_secret`, `auth_token`, `secret_key`, `private_key`, and `session_token` redact their string values; usage-analytics keys (`token_count`, `max_tokens`, `tokens_used`) stay untouched.
- **`@gobing-ai/ts-runtime` + `@gobing-ai/ts-ai-runner`: sync executor de-deprecated and containment extracted (task 0087 R7/R8).** New non-deprecated `NodeSyncProcessExecutor` (node `spawnSync`) is the `getGitContextSync` default; the `SyncProcessExecutor` type is now an interface both sync executors satisfy; the process-group containment machinery moved from `process-executor.ts` to `process-group.ts` as a pure move.

### Other

- **Task 0086/0087 documentation sync.** `docs/03_ARCHITECTURE.md` laya-mlx heading reflects shipped status; `AGENTS.md` package table lists `ts-decision-fm` and `ts-laya-mlx`; runtime README records the `BunSyncProcessExecutor` migration (done in 0087) and the `process-group.ts` extraction.

## [0.5.3] - 2026-09-23

### Added

- **`@gobing-ai/ts-decision-fm`: Apple fm on-device decision backend (feature K, tasks 0083–0085).** New package: `FmDecisionDriver` with k-sample frequency estimation (choice frequencies with declaration-order tie-break, rubric scores with lower-level tie-break, bare noul probabilities, 1−H/ln n confidence), fm schema generation carrying the `x-order` property-order key fm requires, `count-tokens` budget guard that rejects oversized questions before any model invocation, deterministic single-sample mode, fm failure mapping onto the existing decision error taxonomy, and darwin/arm64 platform gating with prerequisite reporting before any decision is attempted. Live tests stay gated on capable hosts; CI stays stub-only. `59305175`.
- **`@gobing-ai/ts-ai-runner`: fm text-only agent shims.** Auth and command shims for the Apple `fm` CLI agent, with stubbed and live-gated test coverage. `00307f37`.
- **`@gobing-ai/ts-ai-runner`: fm-local named backend selector.** Lazy dynamic import via `FM_DRIVER_PACKAGE` (no manifest dependency on `ts-decision-fm`, ADR-028 preserved), failures wrapped as `DecisionConfigError` naming the package, plus spawn-boundary spur rules and ADR-029/030/031 built flips. `c8df4c03`.

### Changed

- **Project-owned feature-verification wiring (ADR-119).** Project-layer `feature-verification` workflow and driver that records the bound PASS/FAIL evidence receipt by loading the receipt seams from the installed `@gobing-ai/spur` bundle; `spur-check-feature` script added. `d7271814`.

### Other

- **`docs`: accept the Apple fm backend design (ADR-029..031).** `7818fead`.
- **`docs(spur)`: feature K corpus — feature file and tasks 0083–0085.** `36508061`.
- **`chore(claude)`: allow spur task commands in local settings.** `d49b1ae5`.

## [0.5.2] - 2026-09-21

### Added

- **`@gobing-ai/ts-laya-mlx`: local laya decision backend (feature J, tasks 0074–0082).** New package: host prerequisite validation with failure translation, worker driving over `ProcessExecutor` with an id-correlated JSON-lines protocol, worker answers mapped onto the neutral decision types, model-artifact resolution and caching through driver options, and a named backend selector in `ts-ai-runner` that adds no `laya` dependency. Ships Apache-2.0 `LICENSE`/`NOTICE` upstream attribution, zero weight artifacts, and a two-layer parity check against shipped fixtures. `93a41396`.

### Fixed

- **`@gobing-ai/ts-laya-mlx`: repair parity harness defects found by the first live run.** Score criteria are sent as the rubric list, not a label map; the categorical score derives as argmax over per-level probabilities (the runtime reports the weighted expectation); malformed worker answers are rejected instead of silently defaulted; the parity runner records measured per-language refund expectations, compares noul probabilities, and forwards caller env. `9826fad7`.
- **`@gobing-ai/ts-ai-runner`: bump verifiedAgainst baselines for pi, claude, codex, and grok.** `85a2d7ab`.

### Other

- **ADR-027/028 — `ts-laya-mlx` backend and one-way selection.** Decision records for the local laya backend and the one-way backend selection contract; architecture docs cover the laya-mlx execution model and invariants. `c45d2ef1`, `ae8aebde`.
- **Feature J registered with its task batch; laya-mlx task verification evidence refreshed after the fix pass.** `b880e746`, `54db33ee`.

## [0.4.70] - 2026-09-20

### Added

- **DecisionMaker input validation + provider error translation (A2).** Validation module rejects malformed questions and response correspondence before either the custom driver or SDK consumes them, and translates question-builder errors into `DecisionRequestError`. Covers kinds, labels, rubric, special dictionary keys, and numeric bounds; provider error mapping is exhaustive. Custom-driver path benefits from the same input checks as the SDK. `a42d37e4`.
- **`@gobing-ai/ts-ai-runner`: export `DecisionMaker` from the barrel and document the capability.** `2bce32c4`.
- **`@gobing-ai/ts-ai-runner`: typesafe driver — client wiring, question/answer mapping, error table.** `a694cdf1`.
- **`@gobing-ai/ts-ai-runner`: DecisionMaker facade with factory, batch ask, and single-question sugar.** `62137d18`.
- **`@gobing-ai/ts-ai-runner`: neutral decision types, question builders, driver contract, and error taxonomy.** `78b6b924`.
- **`@gobing-ai/ts-ai-runner`: pin `@typesafe-ai/sdk` 0.6.0 and add the `decision-boundaries` rule.** `c7ced52b`.

### Fixed

- **`@gobing-ai/ts-dual-workflow-engine`: enforce recovery contract and flow invariants.** Action exceptions obey error policy; audit writes are awaited; unexpected failures finalize run status. Paused snapshots retain only the last action's `ok` bit, effective variables, and a non-empty response digest. Resume restores guard success, transition counts, and terminal exit actions. Existing-key attachment no longer replays actions. Custom persistence adapters preserve `owner_attempt` on creation, attachment, and resume. Flow validation rejects invalid terminals and shadowed edges. Action-finalization failures now propagate. `1cbc05c`.
- **`@gobing-ai/ts-ai-runner`: unique `decisions` bindings in the Decision Making samples (0073 R5).** `8cfc8b46`.
- **`@gobing-ai/ts-ai-runner`: declare state and key in the Decision Making samples (0073 P3).** `7a40f849`.
- **`@gobing-ai/ts-ai-runner`: pin foreign-error passthrough and seal-check explicit baseURL (0072 P3s).** `14d8dd45`.
- **README: add `workflow.run.interrupted` to the event-map parity list.** `53a1c0a`.

### Other

- **ADR-026 — application-owned HITL decision policy + boundary rule.** Chore-level commit recording the boundary decision plus a forbidden-import rule preventing `ts-dual-workflow-engine` from importing `@gobing-ai/ts-ai-runner`. Architecture and design docs updated to match. `8824cd90`.
- **Document `TYPESAFE_BASE_URL` ambient resolution (0072 residual).** `ea2e7fd9`.
- **Feature A2 lifecycle flips (batch 0069-0073).** `0fb13904`.
- **Feature A2 verified and done (ADR-119 pass, batch 0069-0073).** `5a1ea8a0`.
- **Feature A2 re-verified PASS under `--force` (verifyall batch 0069-0073).** `1e4d5a7`.
- **`@gobing-ai/ts-ai-runner`: add `decisionmaker` feature A2 and task batch 0069-0073.** `7dbeb17e`.
- **Design: add `decision-maker` design doc and index it in `docs/04_DESIGN.md`.** `eb06fb20`.

## [0.4.69] - 2026-09-18

### Added

- **`@gobing-ai/ts-ai-runner`: persistent-stdin dispatch for `claude`, `pi`, `omp` (feature B8).** The shim gains `PromptOptions.persistentStdin` (boolean) and a `persistentStdinProtocol.frame` per shim on `AgentShim`; `TeamAgentProcess` gains `AgentProcessOptions.stdinFramer` (default raw text + newline) so every `send()` writes through the frame, including the identity preamble. `claude`: `-p --input-format stream-json --output-format stream-json` keeps the print path alive reading JSONL envelopes until stdin closes (verified `--help`, CLI 2.1.274; `--input-format` only works with `--print`). `pi` / `omp`: `--mode rpc` with no `-p` positional and no `--no-session` — the rpc listener is the long-lived process. omp is a pi fork and shares pi's rpc-dialect frame (`{"type":"prompt","message":<input>}` per line); claude uses the stream-json user envelope (`{"type":"user","message":{"role":"user","content":[{"type":"text","text":<input>}]}}`). Capability-aware callers consult `getAgentSessionCapability(agent).supportsPersistentStdin` first; the `claude` capability row drops its "persistent stdin not yet shim-wired" note. Code paths that do not pass `persistentStdin: true` keep the prior one-shot dispatch unchanged. `5e65faa`.

### Other

- **Root `package.json`: new `gate` script.** Runs `bun run autofix && bun run spur-check` (lint + per-package typecheck + tests + both spur-rule presets) so the developer-side gate mirrors CI in one command. `5e65faa`.

## [0.4.68] - 2026-09-18

### Added

- **`@gobing-ai/ts-ai-runner`: verified per-agent capability matrix on `AgentSessionCapability` (spur 0888, feature B8).** The session-affinity record gains `supportsPersistentStdin` (multi-turn over stdin in one process — claude `--input-format stream-json`, pi/omp `--mode rpc`), `supportsStructuredOutput` (json / stream-json output mode), `verifiedAgainst` (the agent CLI version each row was probed on, e.g. `2.1.274` / `0.154.0`), and optional `note` (the recorded reason for any `false` — an unexplained `false` is a defect). Every `AgentName` row was probed against its installed CLI on 2026-09-18 (`<agent> --help` + `--version`); CLIs absent from the probing host (agy, hermes) carry `verifiedAgainst: 'unverified …'` instead of a fabricated version, and CLI flags that exist but are not shim-wired yet (opencode `-s/--session <id>`, openclaw `agent --session-id <id>` / `--json`) are named in the note rather than guessed `true`. The existing two fields and `getAgentSessionCapability(agent)` keep their names and semantics.
- **`@gobing-ai/ts-ai-runner`: codex non-interactive resume-by-id (spur 0888 R3).** `codex exec resume [SESSION_ID] [PROMPT]` (verified codex-cli 0.154.0) closes the former interactive-picker-only gap: `getPromptCommand` with `sessionId` now emits `exec resume <id> <prompt>` instead of degrading to a fresh `exec`. A `sessionDir`-only request still degrades to fresh `exec` (codex has no session-dir flag), and bare `continue` stays `exec resume --last`. The claude row documents its session model: resume via `--resume <id>`, no session dir — the session id is discovered from process output after the run (the `discoverSessionId` contract).

## [0.4.67] - 2026-09-16

### Added

- **`@gobing-ai/ts-utils`: env-var gateway (`env.ts`).** The sanctioned funnel for `process.env` access, so the set of env consumers stays greppable: `getEnvVar` (only an unset variable yields the fallback — an empty string is a set value), `getEnvVars()` (returns the live `process.env` record, not a copy, so `{ ...getEnvVars(), ...vars }` child-spawn composition sees later mutations), `setEnvVar` (passing `undefined` removes the key, so the save/restore idiom restores absence exactly), `removeEnvVar`, and the null-safe `getAppOptions` reader for `bootstrap.options`. Node-bun only (ADR-008): on `cloudflare-workers` there is no `process` — inject config explicitly (207a6ee).
- **`scripts/lib/env.ts`: dependency-free env gateway mirror for root release tooling.** Root scripts cannot import workspace packages under bun isolated installs, so `getEnvVar`/`setEnvVar`/`removeEnvVar` are mirrored from the ts-utils gateway (keep in sync), and `release-commands.ts` is migrated onto them (1be59f8).

### Changed

- **`@gobing-ai/ts-runtime`: config env access routed through the ts-utils gateway.** Direct `process.env` reads/writes in the config helpers, and in runtime, scheduler, and deepseek-importer tests, now go through `getEnvVar`/`setEnvVar`/`removeEnvVar`. No behavior change (381dffa).
- **Rules: `no-direct-process-env` replaced by the broader `env-var-hygiene` rule.** The old forbidden-import rule only covered src and missed `Bun.env` and aliasing; the new rg-based gate spans `packages/**` and `scripts/**` — src **and** tests — with only the two gateway modules exempt (002723c).

### Fixed

- **`@gobing-ai/ts-infra`: `scheduler.job.executed` events now carry an optional `action` label.** `wrapScheduledHandler` accepts a human-readable `actionLabel` stamped at registration time into the emitted event payload, so consumers can show what the job does (64a85d5).

### Other

- Spur task bookkeeping for the verified chained run 0068 (merge `5e6c772`, contract/doc conflict resolution `868390d`, task-status docs `f51e719`/`ad37bc1`/`ec78378`) and the `builder.bump-ver` config block declaration `3d1d074`.

## [0.4.66] - 2026-09-13

### Fixed

- `ts-ai-runner` emits `agent.invoke.start` only after the process executor confirms spawn. Pre-spawn failures no longer falsely acknowledge claimed messages, preserving bounded redelivery in Spur (G61 / 0831).

## [0.4.65] - 2026-09-12

### Added

- **`@gobing-ai/ts-db`: idempotent message send with receipt replay (spur task 0832 / G61).** New additive verb `InboxMessageDao.enqueueIdempotent(fromId, toId, body, requestKey, inReplyTo?): Promise<{ id, replayed }>` — insert-first, arbitered by a new partial unique index `idx_inbox_messages_request_key` (`WHERE request_key IS NOT NULL`, embedded migration `0014_inbox_messages_request_key`): the same key replayed with the same body + to_id returns the original `{ id, replayed: true }` with no second row, no second `message.enqueued`, and no second delivery; the same key with a different payload throws the new exported `RequestKeyConflictError{ requestKey, existingId }`. Two concurrent submissions of one key cannot both insert — the constraint resolves the race. Keyless sends are untouched (`enqueue` unchanged; NULL keys coexist freely); old rows with a null key keep working. Unit tests cover fresh insert, replay (no new row / no event), body conflict, concurrency, and the keyless path.

## [0.4.64] - 2026-09-12

### Added

- **`@gobing-ai/ts-db`: `InboxMessageDao.release(msgIds)` — release claimed (`injected`) rows back to `queued` (spur task 0831 / G61).** The one missing delivery primitive behind commit-after-claim consumption: `UPDATE inbox_messages SET status = 'queued', updated_at = ? WHERE id IN (…) AND status = 'injected'`, so a drain whose invocation never started stays redeliverable. Only `injected` rows match the guard — a `queued` or `delivered` row is untouched, making double-release a no-op. `injectAttempts` and `injectError` are left intact (the claim counter IS the budget). Emits one `message.requeued` event per released row via the structural sink; new additive `RequeuedMessageDetail` payload type. Unit tests cover the status guard, attempts preservation, redelivery after release, empty-id no-op, and the event payload.

## [0.4.63] - 2026-09-11

### Added

- **`@gobing-ai/ts-ai-runner`: `deepseek` coding agent (`dsh`) shipped as a tier-1 shim (feature I, spur task 0066).** `'deepseek'` joins the canonical agent-id union; the new `dshShim` detects `dsh` via `dsh --version`, runs prompts headless with `--profile headless <input>`, degrades session/model/display options without error (fresh headless run whenever session state or auth cannot be honored — `dsh` reports null auth in headless), and carries null auth/persist/sessions semantics. Registered in the shim registry across tiers, documented in every README capability/registry matrix, and covered by dedicated `shims` + `agent-detector` tests.
- **`@gobing-ai/ts-llm-jsonl-importer`: `deepseek` session-history source over the dsh session store (feature I, spur task 0067).** Discovery roots at `$HOME/.dsh/sessions` (or `<$DSH_HOME>/sessions` when set), matching `session.v3.jsonl` and `session.v3.jsonl.zstd`; walked v3 streams retain the per-session header as one `meta`/`meta` `history_message` row carrying session id, `cwd` and `createdAt`, and map user/assistant messages with the same keep/disposition contract as the other sources, deriving `source_record_id` from `data.message.id` (falling back to the line-hash identity when absent). `.jsonl.zstd` sources decompress through the system `zstd -dc` binary via the ADR-014 `ProcessExecutor` seam before line splitting — a missing binary or corrupt frame raises an actionable `HistoryImportError` naming `zstd` and the file. Raw and compressed imports of the same stream are record-equal modulo storage artifacts; unknown event lines and torn tails follow the registry's `corruptLinePolicy: 'skip'`. README documents the source.

### Fixed

- **`@gobing-ai/ts-llm-jsonl-importer`: deepseek importer tests now isolate `$DSH_HOME`.** The discovery tests read the operator shell's exported `DSH_HOME`, repointing discovery at the real `~/.dsh/sessions` tree in full-suite runs (scanned files 5 vs fixture 2/1) while passing in isolation. `beforeEach`/`afterEach` now save, clear, and restore the variable, and the override test sets `DSH_HOME` to the fixture `.dsh` dir explicitly so the override path is exercised by construction.

### Other

- `chore(spur)`: `no-console-output` rule extended to `scripts/`.
- `docs(spur)`: feature I corpus capture (tasks 0066/0067) and README refresh.

## [0.4.62] - 2026-09-09

### Fixed

- **`@gobing-ai/ts-db`: `BunSqliteAdapter.queryFirst` no longer returns `null` on no row.** `bun:sqlite`'s `Statement.get()` resolves `null` when nothing matches; the adapter passed it through with a cast to `T | undefined`, so the declared contract lied at runtime and diverged from the D1 adapter (which already normalizes). The no-row result is now `undefined`, matching `DbAdapter.queryFirst` and every call site's `=== undefined` reasoning. Repaired two test assertions that codified the `null` behavior (`adapters/bun-sqlite.test.ts`, `adapter.test.ts`) to `toBeUndefined()`.

## [0.4.60] - 2026-09-08

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: cooperative cancellation settles writes and checkpoints before rejecting (feature A21 / ADR-112).** `ImportOptions.signal` / `OpenCodeImportOptions.signal` accept an `AbortSignal` checked at safe boundaries — before schema and checkpoint writes, before each source file, between bounded per-line batches (JSONL), and per source page plus before the single settlement batch (OpenCode) — never inside a transaction: in-flight batch work settles first, then the run rejects with the new `ImportCancelledError` (a `HistoryImportError` carrying `signal.reason`). No invocation-owned write happens after settlement; incremental resume continues from the last committed checkpoint, and the per-file identity stamp moved after each file's line loop so a cancelled mid-file run can never arm the 0675 file-identity short-circuit and silently skip the un-imported tail on resume. Omitting `signal` preserves existing behavior. A cancellation cannot interrupt a synchronous SQLite call — the containing process remains the hard fallback.
- **`@gobing-ai/ts-db` + `@gobing-ai/ts-infra`: per-job execution deadlines with lease-aware consumption (feature A21).**
  `QueueJobDao.enqueue` accepts `timeoutMs` — a positive per-job millisecond deadline or explicit `null` for unlimited;
  omitted inherits the consumer default — persisted alongside the job and surfaced through the embedded migrations.
  `ts-infra` gains the shared `execution-policy` module — one clock per execution, cancellation requested on expiry,
  settlement awaited (never a second timer racing the deadline) — wired through `DbJobQueue` lease consumption, the
  scheduler `register(cron, action, options?)` surface (node + cloudflare adapters), `wrap-handler`, and
  `application-node`.

## [0.4.58] - 2026-09-08

### Added

- **`@gobing-ai/ts-runtime`: process-tree deadline and cancellation containment (spur task 0810).**
  The native `ProcessExecutor` path now owns the full termination lifecycle: an optional finite
  `timeout` deadline and an optional external `cancelSignal` feed a first-wins trigger into one
  group-owned escalation path (group `SIGTERM` → `killGraceMs` grace (default 5000) → group
  `SIGKILL` with a bounded settle), reaping owned Unix descendants that survive the leader while
  holding output pipes or a SQLite write transaction; completion is decided by group liveness,
  never by the leader exiting first. Results distinguish `outcome: 'timeout' | 'cancelled' |
'signal' | 'exit'` (plus `killGraceMs`, and `defaultTimeout: null` for explicit unlimited).

### Changed

- **`@gobing-ai/ts-runtime`: `timeout: 0` no longer disables the deadline — it is rejected.**
  Omitted still inherits the configured default and explicit `null` still means unlimited;
  `0`, negative, fractional, non-finite and out-of-range values now throw `TypeError` before
  spawn instead of silently disabling the deadline. Callers that previously passed `0` to opt
  out must pass `null` (unlimited) or omit the field (default).

### Fixed

- **`@gobing-ai/ts-llm-jsonl-importer`: restored the schema-version ↔ package-version invariant.**
  The `0.4.57` lockstep release bumped package manifests but left the exported
  `HISTORY_IMPORT_SCHEMA_VERSION` constant at `0.4.56`, tripping the bump-or-fail pin in
  `schema-version.test.ts`. The constant now matches `package.json` and the (unchanged) SQL hash
  is pinned under the released version.

## [0.4.57] - 2026-09-07

### Added

- **`@gobing-ai/ts-ai-runner`: precise, attributed quota-exhaustion observations (task 0065).** New `packages/ai-runner/src/quota.ts` classifies only confirmed usage-allowance/credit exhaustion (exact allowlist over structured error envelopes — generic 429, throttling, overload, auth, context/output limits, timeouts and quoted prompt content never classify), bounds evidence to the trailing 8 KiB (`MAX_QUOTA_EVIDENCE_BYTES`), and produces `AgentQuotaObservation` events with a deterministic sha256 `observationId` (stable across redelivery) and UTC-ms `observedAt`. `QuotaObservationProducer` emits `agent.quota.exhausted` at most once per observationId across buffered (ai-runner), streaming/team (team-agent-process, bounded stderr tail) and explicitly opted-in health-probe paths; ordinary doctor stays read-only. Optional `AgentRunOptions.quotaContext` / `AgentProcessOptions.quotaContext` carry exact projectId/executor/agent/model attribution; missing attribution stays observable without inference. `agent.quota.recovered` and its explicit-recovery payload are reserved with `produceRecovery` as the only delivery path — no producer, timer or polling ships (9285ab4).

## [0.4.56] - 2026-09-03

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: effective tool name and alias on `history_tool_call` rows (0739).**
  The DDL gains `effective_tool_name TEXT NOT NULL DEFAULT 'unknown'` and `tool_name_alias TEXT NOT NULL DEFAULT 'unknown'`, appended last so guarded-ALTER databases converge on fresh-DDL column order. `resolveToolIdentity(payload)` derives `effective` by preferring a supplied `effective_tool_name`, then the recorded `tool_name`, then extraction from wrapper arguments (`tool`/`tool_name`/`toolName`/`name`/`command` keys of `args_raw`) and `call_id` prefixes (`call_bash_`, `call_read_`, …); `alias` starts at identity, leaving canonicalization to the consumer. Resolution mirrors Spur migration 0034's backfill CASE and runs at the single insert choke point — typed inserts map the columns directly, while `openCodeBulkWriteOperations` folds them into the payload before its `json_extract` path (94ec779).

## [0.4.55] - 2026-09-03

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: repatriate DDL ownership, schema version, and table registry (E92).**
  `HISTORY_IMPORT_SCHEMA_SQL` gains a `duration_source TEXT` column on `history_message` so derived assistant-step durations are distinguishable from provider-reported ones; the `deriveAssistantDurations` function and its `DURATION_SOURCE_DERIVED` / `DERIVED_DURATION_CEILING_MS` constants move to a new `assistant-duration.ts` seam. A versioned `HISTORY_IMPORT_SCHEMA_VERSION = '0.4.55'` is exported with a hash-pinned test that locks both the version string and the embedded DDL hash, and two table registries are exposed — `IMPORTER_OWNED_TABLES` (15 tables) and the already-public `TYPED_HISTORY_TABLES` — so consumers can discover the importer's contract without re-reading the DDL (d799a0d).

## [0.4.52] - 2026-09-02

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: `history_skill_call` derived table for skill-load behavior (spur task 0735).**
  `HISTORY_IMPORT_SCHEMA_SQL` gains the frozen `history_skill_call` DDL — a provenance contract mirroring `history_tool_call`, plus `skill_name`, an `invocation_kind` `CHECK (user|model)`, and nullable `skill_path` / `args` / `timing`, with four indexes on `session`, `skill_name`, `message_hash`, and `invocation_kind`. A `SkillCall` domain type is exported; the typed-column map and `TYPED_TABLE_COLUMNS_SOURCE_FILE` gain matching entries. Schema application stays idempotent and additive, so zero-skill imports leave the table empty-but-created. Coverage: in-memory DDL assertions (columns / NOT NULL / indexes), DAO typed round-trip, NOT NULL + CHECK + unknown-key rejections, and an import fixture with zero skill activity (827e33c).

## [0.4.51] - 2026-09-02

### Added

- **`@gobing-ai/ts-infra`: real five-field cron in `NodeSchedulerAdapter` plus declarative `bootstrap.scheduler.jobs` (spur task 0734).**
  `register()` now accepts validated five-field cron in local process time (minute `0-59`, hour
  `0-23`, day-of-month `1-31`, month `1-12`, day-of-week `0-7` with `0`/`7` as Sunday; `*`,
  step forms, lists/ranges, and standard day OR semantics). Legacy interval cadences (positive ms
  strings, `* * * * *`, step-N wildcard forms) are preserved as `setInterval`; other valid cron
  self-reschedules with `setTimeout`, never overlaps, skips missed occurrences, and chunks delays
  beyond the platform timer maximum. The grammar is a shared internal module (`scheduler/cron.ts`)
  also used by `runNodeApplication`, which validates `bootstrap.scheduler.jobs`
  (`SchedulerJobConfig`: non-empty `name`/`command` plus exactly one of `intervalMinutes` or a cron
  string) before the user `start` callback, rejecting duplicates, schedule XOR violations, and
  invalid cron with `bootstrap.scheduler.jobs.<index>.<field>` error paths. `SchedulerOptions.jobs`
  and resolved `app.config.scheduler.jobs` expose the definitions as data; ts-infra never executes a
  job `command` itself. The adapter accepts an optional `now()` clock seam. `NodeSchedulerAdapter`
  now supports interval + cron entries with a single ADR-024 drain on `stop()`.

## [0.4.50] - 2026-08-31

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: every typed tool call now retains sanitized `args_raw` (spur task 0064).**
  The todo-tool allowlist is gone: invocation arguments from all typed producers (Claude, Pi, OMP,
  Codex, `agy`, Gemini, Grok, OpenCode) persist through a recursive object/array sanitizer that
  prunes bulky payloads, a bounded serializer that never slices JSON text (oversized output
  collapses into a valid truncation wrapper instead), pre-stringified arguments re-enter the
  structured path, and exact shell-tool matching keeps the capped plain command. Secret redaction
  stays at the persistence `redactRecord` seam and `args_digest` is unchanged (153b364, c9d61ea).

## [0.4.49] - 2026-08-31

### Added

- **`@gobing-ai/ts-llm-jsonl-importer`: Antigravity CLI conversation history import (spur task 0063).**
  A new `agy` source discovers `history.jsonl` under the widened `.gemini/antigravity-cli` root
  and maps display-branch records into the standard history tables: role from `role` with unknown
  types passed through as `record_type`, `conversationId` as the session alias, `cwd` derived from
  `workspace`, and `seq` falling back to the source line like the `geminiSplit` mapper. Legacy
  transcript output stays byte-identical (a1eefc5).

### Fixed

- **`@gobing-ai/ts-llm-jsonl-importer`: bash tool calls retain their command strings in `args_raw`.**
  Bash `tool_use` arguments were previously dropped during normalization, leaving `args_raw` NULL
  for shell commands and breaking post-hoc forensics; the command string is now retained verbatim
  (96762d5).

### Changed

- docs(spur): sync 0063 corpus after wrapup audit (c90f6ab)

### Other

- chore(spur): record 0063 wrapup learnings and metrics (8a8a4d2)

## [0.4.45] - 2026-08-27

### Added

- **`@gobing-ai/ts-ai-runner`: headless `agy` dispatch — `--dangerously-skip-permissions` + workspace re-root.** Print-mode `agy` auto-denies any tool that would prompt (spur 0689), dead-ending expectFile-style automation, so the antigravity-cli prompt command now appends `--dangerously-skip-permissions`; a new `PromptOptions.workspace`, threaded from `buildAgentCommand`, emits `--add-dir` so headless relative file-tool paths land in the real workspace instead of agy's scratch dir (4ce405b).

### Fixed

- **`@gobing-ai/ts-ai-runner`: `agy` resolves as an alias of `antigravity-cli`, and doctor probes executors configured with the `agy` binary name.** The Antigravity 2.0 split design (spur task 0038 R4) registered the `antigravity` legacy id as an alias but dropped the `agy` binary identity — so an executor like `{ name: agy-gemini, agent: agy, model: gemini-3.7-flash-high }` failed detection with `Unknown agent: agy` and reported `missing` in `spur agent doctor`. The `antigravity-cli` shim now carries `aliases: ['antigravity', 'agy']`, and `DoctorRunner.runAllWithExecutors` resolves each executor's `agent` through `resolveAgentName` before the canonical row lookup, so alias-named executors match the detected `antigravity-cli` row instead of degrading to `installed: false` (4b15d19).

## [0.4.44] - 2026-08-26

### Changed

- **`@gobing-ai/ts-llm-jsonl-importer`: codex usage-attribution UPDATE moved into the DAO seam.**
  Raw SQL for attributing codex `_codexUsageCarrier` token counts now lives in
  `codexUsageAttributionUpdateOp` beside the other targeted UPDATE ops (bf6a3c0).

### Other

- chore(project): upgrade package.json (aed7c45)

## [0.4.39] — 2026-08-19

### Added

- **`@gobing-ai/ts-infra`: queue identity on consumer lifecycle events (spur task 0602).**
  `QueueConsumerConfig.queueName?: string` is the optional configured identity; it is
  runtime-required whenever `events` is configured. `QueueConsumerStartedDetail` and
  `QueueConsumerStoppedDetail` now carry a required `queueName: string` emitted
  byte-for-byte from the validated config value. Silent consumers (no `events` bus) keep
  the existing `{}` contract and may omit identity entirely.

### Changed

- **`@gobing-ai/ts-infra` event-enabled consumers must name their queue (ADR-068).** An
  event-enabled `DBQueueConsumer` (one with an `events` bus) constructed without a
  non-empty, already-trimmed `queueName` now throws a `TypeError` whose message begins
  `Queue consumer queueName …` — an observable consumer can never emit an anonymous
  lifecycle row. The name is validated but never normalized; no default, table name, or
  job `type` is substituted.

### Breaking Changes

- **Event-enabled `DBQueueConsumer` constructors and manual lifecycle detail emitters.**
  Consumers that configure `events` must now pass `queueName`; manual construction of
  `QueueConsumerStartedDetail` / `QueueConsumerStoppedDetail` objects (e.g. in typed
  `EventBus` tests or custom emitters) must add the required `queueName: string` field.
  Silent consumers are unaffected.

## [0.4.35] — 2026-08-16

### Fixed

- **`@gobing-ai/ts-dual-workflow-engine` (state-machine dialect): `runActionSequence` no longer drops `ActionResult.setVars`** — spur task 0571. Two drops are closed: (1) intra-state — every action in an onEnter/onExit sequence used to resolve templates against the same vars snapshot the caller passed in, so a mid-sequence setter (e.g. `file.read.into-var` followed by shell actions in the same state) was invisible to the next action; (2) inter-state — the sequence returned only the LAST action's result, and the driver merged only that result's setVars, silently discarding every non-final action's setVars with no warning. The sequence runner now accumulates setVars from every action (including continued-past failures and the terminal/failing action itself), threads them forward before the next action runs, and returns the accumulated map as `ActionStepResult.setVars`; the state-machine driver merges that map (onEnter and onExit). The transition-flow dialect was already correct (per-node immediate merge) and is unchanged. Behavior contract change by design: intra-sequence setVars visibility changes from never to always — every previously working consumer had its setter alone/last in its state.

## [0.4.31] — 2026-08-13

### Added

- `@gobing-ai/ts-dual-workflow-engine`: workflow YAML accepts an optional rule-style
  `extensions` block (`actions` / `guards` relative module paths) in both dialects;
  `collectWorkflowExtensions` maps it to `WorkflowExtensionRef[]` (kind order
  `actions` then `guards`) without importing or resolving paths. Not breaking —
  defs without `extensions` still parse.

## [0.4.29] — 2026-08-12

### Added

- **Observability — Event Severity:** introduced `EventSeverity` (`'info' | 'warning' | 'error'`) and the `WithEventSeverity` mixin in `@gobing-ai/ts-utils`, then stamped a producer-owned severity on every observability event across the workspace: `@gobing-ai/ts-infra` (event-bus lifecycle `bus.emit.done`/`bus.emit.noop`/`bus.handler.error`/`bus.handler.async.enqueued`, api-client request errors, db job-queue lifecycle, scheduler `queue.stats`), `@gobing-ai/ts-ai-runner` (agent started/stopped/message.sent), `@gobing-ai/ts-dual-workflow-engine` (run/node/action/hitl/resume/deny events) and `@gobing-ai/ts-rule-engine` (rule run/eval events) — so consumers can filter or route events by importance.

### Changed

- **Rule-engine & workflow `ExtensionRef` now carries the authored relative path:** `absPath` replaced by `path` + declaring `baseDir`; the shared loader validates the authored path directly, so extensions survive cwd/portability changes (task 0060 C2).

### Fixed

- **`history_etl_*` DDL is single-owned (importer):** `HISTORY_IMPORT_SCHEMA_SQL` no longer hard-codes any `CREATE TABLE history_etl_*`; every built-in ETL table is created solely by `ETL_TABLE_DDL` / `ensureTargetTables` looping `SOURCE_DEFINITIONS`. Adding a new built-in source no longer requires editing the static SQL, and `omp`/`grok`/`agy` are no longer dependent on first-import DDL. `applyHistoryImportSchema` still materializes all built-in ETL tables, so migrate-then-insert callers are unaffected (task 0061 R16).
- **`ProcessExecutor.runStreaming` no longer replaces the parent environment:** a partial `env` now merges with the parent (matching `run()`, execa `extendEnv: true` semantics). The old replace behaviour is opt-in via `envMode: 'replace'` on `ProcessOptions` / `PipeProcessOptions` (task 0060 F5).
- **Unsupported cron expressions now fail loud instead of misfiring every 60s:** `NodeSchedulerAdapter.register`/`parseInterval` throws a `RangeError` for anything other than a positive millisecond number, `* * * * *`, or `*/N * * * *` — a real 5-field expression like `0 3 * * *` can no longer silently run at the wrong cadence (task 0060 F7).
- **Remote `$schema` fetch is dual-gated:** `readSchema` refuses unless BOTH `allowRemote: true` and an explicit `fetch` are supplied — `allowRemote` alone no longer implies a (nonexistent) built-in fetch, and `fetch` alone is not an opt-in (task 0060 F2).
- **`deFlattenKeys` no longer pollutes `Object.prototype`:** `__proto__` / `constructor` / `prototype` key segments are skipped (task 0060 F1).
- **Inbox & DB drain loops are paged:** `drainPending` (ts-db) and the ai-runner inbox drain no longer load an unbounded row set into memory; both iterate in bounded pages (task 0060 F10/R10/R11).
- **JSONL importer batches writes and ensures tables per adapter:** per-adapter `ensureTargetTables` plus batched record/ledger writes prevent partial-import corruption and cut I/O round-trips (task 0060 F8/F9/R13).
- **Rule-engine `scanFiles` buffering is capped and authored extension paths are passed through:** `MAX_SCANNED_FILE_BYTES` (2 MiB) skip prevents memory blowups on huge files; extension paths reach the loader unmutated (task 0060 R12/R15).
- **Gemini auth tightened** in the ai-runner provider path (task 0060 R14).

### Security

- **Shell action results are redacted before persistence:** `workflow.run` action rows scrub `stdout`/`stderr` by default via a new `WorkflowRunOptions.redactor` hook (task 0060 F4).
- **`walkDir` is cycle-safe and root-confined:** directory symlink cycles and symlinks escaping the start root are skipped; in-root directory symlinks are still traversed (task 0060 F3).
- **Workflow reseed is atomic:** a failed reseed can no longer leave half-rebuilt run/node/action state (task 0060 F6).

### Breaking Changes

- **Event payloads now require `severity`:** event detail interfaces across the affected packages (e.g. `ApiRequestErrorDetail`, `EmitDoneDetail`, `QueueJobFailedDetail`, and the workflow/agent/rule event payloads) gain a required `severity: EventSeverity` field; code constructing these payloads must supply it.
- **`getGitContext` is now async** (`@gobing-ai/ts-ai-runner`): it returns `Promise<string | null>` and defaults to the canonical `ProcessExecutor` (`nodeBunFactory.createProcessExecutor()`), not the deprecated `BunSyncProcessExecutor`. Callers must `await` it. A deprecated `getGitContextSync` keeps the old sync semantics for one release (ADR-023 A2 addendum, task 0061 R17).
- **`@gobing-ai/ts-db` main barrel no longer value-exports `D1Adapter`** — import it from `@gobing-ai/ts-db/d1` or use `createDbAdapter({ driver: 'd1' })` (ADR-005 addendum, task 0060 C1).

## [0.4.28] — 2026-08-12

### Added

- None.

### Changed

- **Documentation & Architecture — Monorepo Constitution & Export Surfaces:** integrated project constitution (`docs/99_PROJECT_CONSTITUTION.md`), frontmatter metadata contracts across `docs/00_ADR.md` through `docs/05_FEATURES.md`, package export surfaces index (`docs/design/package-exports.md`), and updated subpath documentation for `@gobing-ai/ts-db/schema` and `@gobing-ai/ts-runtime`.

### Fixed

- **Release toolchain — Test mock isolation & output leaks:** eliminated top-level `mock.module()` pollution in `release-commands.test.ts` by adding injectable parameter seams (`deps`/`options`) on release commands, and added customizable `log` parameter seam to suppress stdout leaks during `bun test`. Encapsulated raw `history_import_checkpoint` SQL deletion under `jsonl-importer-dao.ts`.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.27] — 2026-08-11

### Added

- **Release toolchain — `bump-ver --push` GitHub Actions Publish verification:** `bump-ver --push` now verifies that pushing the aggregate release tag triggered a corresponding `publish.yml` workflow run before completing. Performs bounded lookups (`gh run list`) for a matching run; if a push event is missed, it recovers by dispatching a single `workflow_dispatch` run at the same immutable tag ref. Reports the run ID and URL or fails loudly on error.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.26] — 2026-08-11

### Added

- **`@gobing-ai/ts-llm-jsonl-importer` — OMP envelope normalization:** normalized current OpenCode/OMP message envelopes, flat `toolCall` blocks, and filename-based session keys into canonical contract records.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.25] — 2026-08-10

### Added

- **`@gobing-ai/ts-llm-jsonl-importer` — Full-mode reconciliation & atomic validation:** added `reconcileFullImport` for single-batch source-scoped stale row sweeps, OpenCode full mode reconciliation, and line-atomic validation so schema-invalid splits reject the whole line without leaving orphaned rows behind.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.24] — 2026-08-10

### Added

- **`@gobing-ai/ts-llm-jsonl-importer` — OpenCode SQLite history importer (`runOpenCodeImport`):** added `runOpenCodeImport` and `OpenCodeImportOptions` in `opencode-importer.ts` to import OpenCode session history directly from OpenCode's SQLite database (`~/.local/share/opencode/opencode.db`) into `history_message` and `history_tool_call` forensic contract tables. Includes support for incremental resume, SHA-256 record checksum deduplication, redaction rule application, and batch database operations.
- **`@gobing-ai/ts-llm-jsonl-importer` — OpenCode source definition & mappers:** widened `LlmJsonlSource` to include `'opencode'` and added OpenCode record mappers in `mappers.ts` and DDL/DML DAO helpers in `jsonl-importer-dao.ts`.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.23] — 2026-08-08

### Added

- **`@gobing-ai/ts-llm-jsonl-importer` — `normalizeSourceFilePaths()` migration export:** idempotent rewrite of `source_file` to its realpath identity across `history_import_checkpoint`, `history_import_ledger`, typed contract tables (`history_message`, `history_tool_call`), and any present `history_etl_*` tables. Checkpoint rows that describe the same physical file under both a symlink path and a real path collapse per `(source, realpath)`, keeping the highest `last_imported_line` so incremental resume does not re-import already-seen content. `record_hash` is intentionally left alone — it is path-representation dependent by construction, and pre-migration rows are grandfathered. The resolver is injected as `(sourceFile) => string | null | undefined` so the DAO stays decoupled from the runtime `FileSystem` seam. Exported from the package barrel alongside `applyHistoryImportSchema`.

### Changed

- None.

### Fixed

- **`@gobing-ai/ts-llm-jsonl-importer` — `source_file` realpath normalization at discovery:** discovered and explicit file paths are canonicalized via optional `FileSystem.realPath` before they become checkpoint keys, ledger rows, or `record_hash` inputs. Without this, the same physical session file reachable via a symlink (e.g. `$HOME/.claude/projects` → a dotfiles tree) and via its real path produced divergent checkpoint/ledger keys, duplicate checkpoint rows, and silent full-corpus re-imports. When `realPath` is absent (injected/in-memory doubles) or throws (e.g. ENOENT), the original path is kept — discovery never fails because of normalization.

### Security

- No security fixes in this section.

### Breaking Changes

- `@gobing-ai/ts-llm-jsonl-importer` (patch behavior): when `FileSystem.realPath` is available, stored `source_file` values and new `record_hash` inputs use the realpath. Consumers that compare `source_file` to a non-realpath string, or that assumed symlink-form paths, must realpath (or call `normalizeSourceFilePaths`) for identity checks. Pre-migration `record_hash` values are unchanged and still dedupe correctly against their original path representation until those rows are re-imported under the new form.

## [0.4.20] — 2026-08-07

### Added

- **`@gobing-ai/ts-llm-jsonl-importer` — typed `history_message` / `history_tool_call` contract tables:** the static import schema now declares two typed contract tables in addition to the per-source `history_etl_*` tables. `history_message` holds canonical message rows (`session_id`, `seq`, `turn_index`, `role`, `record_type`, `disposition`, `ts`, `duration_ms`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `cost_usd`, `content_text`, `cwd`, `provenance`, `run_id`, `task_wbs`); `history_tool_call` holds the matching tool-call rows (`tool_name`, `args_digest`, `status`, `started_at`, `completed_at`, `duration_ms`, `result_bytes`, `error_text`) plus a `message_hash` foreign key back to the parent message. Both tables get supporting indexes (`(source, session_id, seq)`, `ts`, `tool_name`, `message_hash`). The single-source `GROUP BY tool_name` query path no longer needs `JSON_EXTRACT`.
- **`@gobing-ai/ts-llm-jsonl-importer` — per-source `*Split()` mappers wired into the built-in registry:** `pi`, `claude`, `codex`, `omp`, `grok`, and `agy` now route their raw JSONL through the `customSourceDefinition(..., split, fieldMap, schema)` factory in `sources.ts`. Each mapper classifies records into the `history_message` / `history_tool_call` contract tables (e.g. Claude `tool_use` blocks emit one `history_tool_call` row referencing the parent message via `message_hash`; Grok `phase_changed` / `turn_started` / `hook_execution` etc. land as `meta`; AGY `USER_INPUT` / `PLANNER_RESPONSE` / `ERROR_MESSAGE` / `RUN_COMMAND` / `CONVERSATION_HISTORY` / `CHECKPOINT` / `GENERIC` route by role + disposition per task 0463). Built-in sources: `pi` → `.pi/agent/sessions`, `claude` → `.claude/projects`, `codex` → `.codex/sessions`, `omp` → `.omp/agent/sessions`, `grok` → `.grok/sessions`, `agy` → `.gemini/antigravity-cli/brain`. `LlmJsonlSource` widens to include `omp` / `grok` / `agy`.
- **`@gobing-ai/ts-llm-jsonl-importer` — `unknownRecords` counter on `ImportResult`:** `runJsonlImport()` now reports `unknownRecords: number` on the result, populated from any split entry whose normalized `disposition === 'unknown'` (e.g. Grok records with no type discriminator or an unlisted empty type). The previously-empty bookkeeping field is now a first-class counter; existing consumers ignore it.
- **`@gobing-ai/ts-llm-jsonl-importer` — `SplitEntry` export + `one-to-many` split wiring:** the `SplitEntry` interface (`{ targetTable?: string; record: JsonObject }`) is now exported from the package barrel alongside `SplitConfig`. The `SplitConfig` `custom` mode accepts `readonly (JsonObject | SplitEntry)[]` and honours per-entry `targetTable` with the resolution order `entry → splitConfig → definition`, so a single split call can fan out to multiple tables.
- **`@gobing-ai/ts-llm-jsonl-importer` — typed INSERT path on the contract tables:** `insertRecord` selects between the generic `payload_json` insert (for `history_etl_*` tables) and a typed insert (for the contract tables) using an internal `TYPED_TABLE_COLUMNS` allowlist. The typed path refuses to persist unknown column names — it throws `HistoryImportError` with the offending keys + the expected set — so a mapper that drifts from the contract cannot silently land in SQLite. Generic tables keep the existing `payload_json` path unchanged.

### Changed

- None.

### Fixed

- **`@gobing-ai/ts-llm-jsonl-importer` — `_messageSplitIndex → message_hash` linkage is now stable across the insert pass:** `runJsonlImport()` now does a two-pass insert — first pass prepares (normalize, validate, redact, hash) every split entry, second pass resolves `normalized._messageSplitIndex` against the prepared `recordHashBySplitIndex` map and assigns `normalized.message_hash` before the INSERT. Previously the per-entry loop deleted `_messageSplitIndex` before any message row had been hashed, so tool-call rows never saw their parent `message_hash` and the `(source, session_id, seq)` join worked but `history_tool_call.message_hash` was always NULL for fan-out sources.
- **`@gobing-ai/ts-llm-jsonl-importer` — `VALID_TABLE_NAME` widens to `/^history_[a-z_]+$/`:** the validator used to reject `history_message` / `history_tool_call` (note: `history_` not `history_etl_`), which was a hard-coded assumption from the generic-table-only era. Custom source definitions can now reference any `history_<snake>` table — including the new contract tables — without tripping the validator or the split-table override.

### Security

- No security fixes in this section.

### Breaking Changes

- `@gobing-ai/ts-llm-jsonl-importer` (minor): `LlmJsonlSource` widens to include `omp` / `grok` / `agy`. Consumers narrowing on the closed union (e.g. an exhaustive `switch` over built-in source names) must widen to `string` or add the new branches. `ImportResult` gains a required `unknownRecords: number` field; existing consumers that destructure it as a fixed-shape object must accept the extra key.

## [0.4.18] — 2026-08-04

### Added

- `@gobing-ai/ts-dual-workflow-engine`: declarative `failureStates` — a subset of
  `terminalStates`. A run reaching a failure terminal now finalizes via `lifecycle.fail`
  (status `failed`, reason `terminal:<state>`) instead of `lifecycle.done`. When absent,
  every terminal is a success (unchanged behavior). Validation rejects failure states that
  are not declared or not present in `terminalStates`.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.16] — 2026-08-03

### Added

- None.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

## [0.4.15] — 2026-07-31

### Added

- Enriched `queue.*` EventBus detail payloads in `@gobing-ai/ts-infra` for System Events observability. `queue.consumer.started` / `queue.consumer.stopped` now carry config snapshots and drain outcomes (previously zero-arg, empty-payload). `queue.job.enqueued` adds `enqueuedAt`, `maxRetries`, `delayMs`, `ttlMs`. `queue.job.completed` adds `durationMs` and `attempt`. `queue.job.failed` adds `maxRetries` and `durationMs`; `queue.job.retrying` adds `maxRetries` and `error`. Details remain correlator-grade — the business payload `T` is never emitted on the bus. New named detail interfaces (`QueueJobRef`, `QueueJobEnqueuedDetail`, `QueueConsumerStartedDetail`, `QueueConsumerStoppedDetail`, `QueueJobCompletedDetail`) are exported from `@gobing-ai/ts-infra`.
- Injectable `RuntimePaths` seam in `@gobing-ai/ts-runtime` (ADR-023 A1): new `RuntimePaths` value type (`{ readonly cwd: string; readonly home: string }`) and `ambientRuntimePaths()` factory exported from the barrel. `createNodeFileSystem(root?, paths?)` and `ProcessExecutorConfig.paths` accept an optional anchor — injected `paths.cwd` seeds the project-root walk / applies to runs with no explicit per-call `cwd` (precedence: explicit > injected > ambient). `@gobing-ai/ts-llm-jsonl-importer` gains `ImportOptions.paths`; with no injection every call site behaves exactly as before.
- Open source registry in `@gobing-ai/ts-llm-jsonl-importer` (ADR-023 A3): `runJsonlImport()` now accepts `source: string | SourceDefinition` — strings resolve from the built-in registry (unknown strings throw `HistoryImportError`), and a custom `SourceDefinition` object is validated and used directly. The `source` fields on `SourceDefinition`, `TransformContext`, and `ImportResult` widen from the closed `LlmJsonlSource` union to `string` so a custom source name flows through checkpoints, the ledger, and the result. New exports: `resolveSourceDefinition()`, `validateSourceDefinition()`, and `VALID_TABLE_NAME` (the `/^history_etl_[a-z_]+$/` gate). Custom target tables are created on demand (`CREATE TABLE IF NOT EXISTS`, idempotent for built-ins). `LlmJsonlSou…
- `@gobing-ai/ts-infra`: `NodeSchedulerAdapter` accepts a `NodeSchedulerAdapterConfig` (`{ drainTimeoutMs?: number }`) and exports it from the `scheduler-node` subpath, so the shutdown drain bound (ADR-024) is configurable without injecting a whole adapter. The auto-wired path in `createNodeApplication` keeps the 30000 ms default.

### Changed

- None.

### Fixed

- `@gobing-ai/ts-infra`: `DBQueueConsumer.stop()` no longer reports a false clean drain. The poll cycle was launched as a floating promise, and `inFlight` is only incremented after `claimReady()` resolves — so a `stop()` landing in that window observed `inFlight === 0`, exited the drain loop immediately, and emitted `queue.consumer.stopped` with `drained: true` while the cycle went on to claim and run handlers after `stop()` had resolved. On shutdown those jobs stayed `processing` until the visibility timeout reclaimed them. `stop()` now awaits the in-flight cycle, still bounded by `drainTimeoutMs`.
- `@gobing-ai/ts-infra`: `NodeSchedulerAdapter.stop()` now drains in-flight scheduled ticks, bounded by a configurable `drainTimeoutMs` (default 30000), instead of resolving while an action is mid-execution. Previously each tick was launched as a floating promise with no retained handle, so `stop()` could clear future timers but not await a tick already running — `await app.stop()` followed by process exit could tear down an action partway (torn DB write, half-flushed batch). The shared `settleWithin` bound is extracted to a new internal `internals/drain` module used by both the queue consumer and the scheduler. `SchedulerAdapter.stop()` signature is unchanged; `stop()` may now block up to `drainTimeoutMs` when a tick is in flight, which is the behaviour `Application`'s deterministic reverse-fan-out shutdown already assumed. See ADR-024.
- `@gobing-ai/ts-infra`: `runNodeApplication` no longer silently overwrites a caller-supplied `SchedulerOptions.adapter`. The Node bootstrap path unconditionally constructed a fresh `NodeSchedulerAdapter` when `scheduler.enabled === true`, discarding any injected adapter — a documented DI point (`application/types.ts`) and the only bootstrap route to set `drainTimeoutMs` (ADR-024) on the auto-wired adapter. It now uses `schedulerOpts.adapter ?? new NodeSchedulerAdapter()` and forwards `entries`. Callers passing both `enabled: true` and an adapter previously got the built-in; they now get their own. Callers not passing an adapter are unaffected. Behavioural change (not signature): classified as Fixed because the prior behaviour contradicted the documented contract.
- `@gobing-ai/ts-utils`: `deepMerge()` now skips a `__proto__` key in `source`. Plain assignment invoked the inherited `__proto__` setter, giving the returned object an attacker-controlled prototype, so `deepMerge(defaults, JSON.parse(userInput))` could resolve absent keys through it. `Object.prototype` was never affected (each level is a fresh spread) and stays clean.
- `@gobing-ai/ts-llm-jsonl-importer`: registry `defaultRoots` (`.claude/projects`, `.codex/sessions`, …) now resolve against the user home directory instead of the ambient working directory. Previously, invoking `runJsonlImport` from any cwd ≠ `$HOME` resolved the home-relative roots to nonexistent paths and silently discovered zero files for every built-in source. Explicit `ImportOptions.roots` keep invocation-directory (cwd) semantics.

### Security

- No security fixes in this section.

### Breaking Changes

- `@gobing-ai/ts-infra` (minor): `queue.consumer.started` and `queue.consumer.stopped` EventBus handlers typed against `QueueEvents` must now accept a detail object instead of being zero-arg. `QueueJobFailedDetail` and `QueueJobRetryingDetail` gained required `maxRetries` (and `error` on retrying) fields. Runtime JS listeners that ignore arguments keep working.
- `@gobing-ai/ts-llm-jsonl-importer` (type-level only, no runtime change): `SourceDefinition.source`, `TransformContext.source`, and `ImportResult.source` widen from the closed `LlmJsonlSource` union to `string` (ADR-023 A3). Only consumers narrowing on the union (e.g. an exhaustive `switch` over built-in source names) need to widen their types.

---

## [0.4.14] — 2026-07-28

### Added

- None.

### Changed

- None.

### Fixed

- **`ts-runtime` — descendant-safe one-shot cancellation (spur#0365):** buffered commands that receive an
  abort signal now run in an isolated Unix process group and terminate the whole group, preventing shell
  descendants from retaining stdout/stderr pipes after the observed process is cancelled. Windows keeps
  the existing direct-child cancellation fallback.

### Security

- No security fixes in this section.

### Breaking Changes

- None.

---

## [0.4.13] — 2026-07-28

### Added

- **`ts-runtime` — tee-capable buffered process observation (spur#0365):**
  `ProcessOptions.onOutput` receives timestamped stdout/stderr chunks while `run()` continues to return
  the complete buffered `ProcessResult`. Observer failures are isolated from child I/O.
- **`ts-ai-runner` — correlated agent execution (spur#0365):** `AgentRunOptions` forwards the output
  observer and an application-owned `{ runId, executionId, actionId? }` correlation object; the same
  correlation is present on `agent.invoke.start` and `agent.invoke.exit`.
- **`ts-dual-workflow-engine` — action identity in runner context (spur#0365):** the engine passes its
  persisted action-row id as optional `ActionRunContext.actionId`, allowing downstream streaming and
  control events to target the exact action without changing persistence.

### Changed

- None.

### Fixed

- None.

### Security

- Raw process output remains application-owned; consumers must redact before forwarding it to logs,
  event buses, or durable traces.

### Breaking Changes

- None.

---

## [0.4.12] — 2026-07-27

### Added

- **`ts-dual-workflow-engine` — pause/resume variable persistence (spur#0366 R1/R2/R3/R11):**
  `WorkflowPersistenceAdapter` gains `loadLatestStateSnapshot(runId): Promise<{ state: string; data:
Record<string, unknown> } | undefined>`, returning the most recent `workflow_states` row (DB adapter
  orders by `created_at DESC, rowid DESC`) plus its parsed `data_json`. `RunLifecycle.enter`,
  `commitHop`, and `pause` each accept an optional trailing `vars?: Vars` and, when supplied, embed it
  as `effectiveVars` inside the persisted snapshot's `data`. `pause()` additionally writes a **fresh**
  state snapshot before `savePhase` + `finalizeRun`, capturing `onEnter setVars` (e.g. `__hitlAnswer`)
  that previously never reached disk. Both driver loops (state-machine, transition-flow) thread the
  run-local `vars` through every lifecycle touchpoint. `WorkflowService.resumeRun` loads the latest
  snapshot, extracts `effectiveVars`, and merges them with caller-supplied `options.vars` (caller
  wins), so resumed runs keep their HITL answers and other runtime vars. Backward compatible: old
  snapshots without `effectiveVars` yield `{}`; non-string entries are dropped defensively.

---

## [0.4.11] — 2026-07-21

### Added

- **`ts-dual-workflow-engine` — `saveActionStart` forwards resolved step options to the observability seam (spur#0310 / task 0054):**
  `WorkflowPersistenceAdapter.saveActionStart(runId, node, kind, options?)` accepts an optional 4th
  param `options?: Record<string, unknown>`. The sole call site (`runActionStep` in `action-step.ts`)
  forwards the **resolved** options map (post-`resolveTemplates`), so a mirroring/observability
  wrapper (e.g. Spur’s `ObservableWorkflowAdapter`) sees what will actually run — agent argv, prompt
  summary, etc. — instead of raw templates. Additive and optional: existing 3-arg implementors and
  callers compile unchanged. Both adapter implementations (SQLite + in-memory) accept and ignore
  the 4th arg — **mirror, never persist**: the action-row INSERT is byte-identical with or without
  `options` (no new column, no altered row, no schema change). The engine does **not** redact
  (it cannot know which Spur option keys hold secrets); redaction stays with the consumer’s
  observability layer. Covered by unit tests on the call site and both adapters (including a SQL
  path that asserts secret-bearing tokens never land in `action_runs`). Spur-side adoption and
  `workspaces.catalog` re-pin remain out of repo.

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this release. Options may carry secrets in memory when a consumer wraps the
  adapter; they are never written to the persistence layer (see Added above).

### Breaking Changes

- None. The new `options` parameter is optional; all existing 3-arg callers and implementors remain
  valid.

---

## [0.4.10] — 2026-07-15

### Added

- **`ts-runtime` — `ProcessRegistry` for full process watch lists (spur#0264 / Spur M1):** new
  `ProcessRegistry` interface + `InMemoryProcessRegistry` / `createInMemoryProcessRegistry()` track
  every `ProcessExecutor` invocation with minimum metadata (`id`, `label`, `command`, `args`, `pid?`,
  `startedAt` / `exitedAt`, `exitCode`, `source`, optional `teamId` / `agentId`, `status`).
  `NodeProcessExecutor` accepts optional `ProcessExecutorConfig.registry` and records `run` /
  `runStreaming` (defaults: buffered runs → `source: 'one-shot'`, streaming → `source: 'other'`).
  Options accept `source` / `teamId` / `agentId`. API: `listExecutions(filter?)`, `getExecution(id)`,
  `subscribe`, `begin` / `update` / `complete` / `clear`. In-memory only (not durable across restarts);
  ring-buffer retention (default max 1000). Without a registry, executor behavior is unchanged
  (additive / non-breaking).

### Changed

- None.

### Fixed

- None.

### Security

- No security fixes in this release.

### Breaking Changes

- None. All changes are additive optional APIs.

---

## [0.4.9] — 2026-07-13

### Added

- **`ts-infra` — platform lifecycle-bus propagation wired through the application layer:** `EventBus` accepts an optional `lifecycleBus` and forwards pre-emit / post-emit / error breadcrumbs for every `bus.emit.*` event. The file observer, `ApplicationNode`, and `APIClient` now propagate the bus end-to-end so downstream consumers (telemetry, rule-engine, ai-runner) observe a single canonical event stream instead of package-local notifications.

- **`ts-db` — durable `message.*` events emitted through a structural sink on `InboxMessageDao`:** `InboxMessageDao` now accepts an optional `events` sink (`EventBus<InboxMessageEvents>`) and emits `message.enqueued`, `message.delivered`, and `message.failed` breadcrumbs through it. The sink is structural (typed by interface, not by class), so any compatible `EventBus` works without an adapter. Lifecycle-bus integration test exercises the real adapter.

- **`ts-rule-engine` — `RuleEngineOptions` accepts a `lifecycleBus`:** Rule evaluation, fixer runs, and evaluator dispatch (`ripgrep`, `sg`, `exit-code`) publish breadcrumbs on the shared bus, enabling cross-package rule-event correlation.

- **`ts-dual-workflow-engine` — `WorkflowService` propagates `lifecycleBus`:** `WorkflowService`, `Host`, and the run-lifecycle layer thread the bus through transition-request and edge-case paths, so workflow state changes become observable system events.

- **`ts-ai-runner` — `TeamOrchestrator` and `TeamAgentProcess` accept a `lifecycleBus`:** Agent and process events (spawn, exit, reply) now publish to the shared bus. `messages.formatMessage` and the orchestrator's flush-inbox loop are bus-aware.

### Changed

- **`ts-runtime` — `ProcessExecutor` published as the canonical interface behind the factory:** `ProcessExecutor` is now a first-class exported type (not just a concrete class). The factory returns the interface, so consumers depend on the seam rather than the Bun/Node adapter. Deprecation guard `no-deprecated-process-executor-construct` enforced via spur rule.

- **`ts-ai-runner` — owned `MessageStore` port; decoupled from `ts-db` in production:** `TeamOrchestrator` now imports `MessageStore` + `DrainedMessage` from the local `./message-store` module instead of `InboxMessageDao`. `InboxMessageDao` satisfies the port structurally — no adapter class — and `@gobing-ai/ts-db` moves to `devDependencies`. In-memory test doubles `implements MessageStore` directly; the unsafe `as never` casts are gone. A compile-time `InboxMessageDao → MessageStore` assignability assertion guards the boundary.

### Fixed

- **`ts-dual-workflow-engine` — transition-request and edge-case paths no longer drop the lifecycle bus** during host delegation.

### Security

- No security fixes in this release.

### Breaking Changes

- None. All changes are additive (new optional `lifecycleBus` / `events` parameters) or refactor-only (`MessageStore` port preserves behavior). Consumers who construct `InboxMessageDao`, `RuleEngineOptions`, `WorkflowService`, or `TeamOrchestrator` without the new options continue to compile and run unchanged.

---

## [0.4.8] — 2026-07-12

### Added

- **`ts-ai-runner` — Grok (`grok`) registered as a tier-1 coding agent:** New canonical `AgentName` `"grok"` (binary `grok`, tier 1) joins `AGENT_SHIMS`, `DISPLAY_ORDER`, and `TIER1_PRIORITY` next to `hermes` and `omp`. The `AgentShim` builds headless argv as `grok -p <input>` (or `-c` for continue, `-m <model>`), maps ai-runner `OutputMode` `text → plain` and `json → json` via `--output-format`, and exposes `getAuthCommand = null` because Grok has no CLI auth-status verb. `AgentDetector` parses the real `grok --version` shape (`grok 0.2.93 (<sha>) [stable]`); `DoctorRunner` emits a `grok` row. README §"Supported agent identifiers" and the agent-behavior table are updated.
- **`ts-ai-runner` — Grok auth probe via `XAI_API_KEY` or `~/.grok/auth.json`:** New `checkGrokAuth` branch in `agents/auth-shims.ts` resolves the tri-state `AuthState` without false-negatives to `'unauthenticated'` when only credentials are present but no CLI verb exists: a non-empty `XAI_API_KEY` env or a non-empty `~/.grok/auth.json` returns `'authenticated'`; absence returns `'unknown'`. Keeps `DoctorResult.usable` driven by liveness (per the 0.4.0 contract) and never feeds run-readiness.
- **Docs — Feature `A` and tasks `0046`–`0048` for Grok support:** Feature file `docs/features/A_add-grok-coding-agent-to-ts-ai-runner.md` (status `active`, P1) with nine gherkin acceptance criteria covering registry membership, argv mapping, help/version, detector parse, auth tri-state, doctor row, README listing, output-mode mapping, and the null-auth-command invariant. Linked tasks `0046` (shim + registry membership, `done`), `0047` (auth probe + detector/doctor coverage), and `0048` (Grok documented as a supported coding agent).

### Changed

- **`ts-ai-runner` — `DISPLAY_ORDER` and `TIER1_PRIORITY` extended for Grok:** `AgentShim` registry now covers ten agents; `grok` is appended to both priority lists after `hermes` and `omp` to keep auto-select deterministic for the existing preferred agents. No behaviour change for other agents.

## [0.4.7] — 2026-07-11

### Added

- **`ts-db` — `DbAdapter.batch()` for atomic multi-statement writes:**

- **`ts-dual-workflow-engine` — `commitTransition` and `commitHop` for crash-safe workflow persistence:** `WorkflowPersistenceAdapter.commitTransition()` atomically commits a transition record + state snapshot + optional phase write in one batch. `RunLifecycle.commitHop()` wraps all per-step persistence into the same atomic call, replacing the prior `recordTransition` + `saveWorkflowState` pair that left a partial-state window on crash. All three commit sites (`service.ts`, `state-machine.ts`, `transition-flow.ts`) now use `commitHop`. `RunLifecycle.enter(persist=false)` skips persistence after a `commitHop` to avoid duplicate writes.

- **`ts-runtime` — Optional streaming and symlink-safe extension confinement:** Two new optional `FileSystem` methods: `readFileStream(path)` returns an `AsyncIterable<string>` for O(line) memory file processing, and `realPath(path)` resolves the canonical symlink-free path. `LoadExtensionsOptions.realPath` opts into the symlink-safe confinement check that follows symlinks after the string-level guard and rejects escapes. Node/Bun implementations use `createReadStream` and `realpathSync`; CF stubs omit both. Composition sites in `ts-rule-engine` and `ts-dual-workflow-engine` forward the option from caller options.

- **`ts-llm-jsonl-importer` — Streaming JSONL reader:** The importer's line reader now uses `FileSystem.readFileStream` when available (falling back to `readFile` + split), enabling O(line) memory imports of multi-GB LLM history files. Behavior is identical to the previous `readFile` path — same `source_line` values and same `ImportResult`.

### Changed

- **`ts-dual-workflow-engine` — Atomic persistence by default for all workflows:** Workflow state machines no longer write transitions and state independently; every persisted transition now commits as one batch. The change is internal but eliminates a class of crash-recovery bugs that could leave the transition log ahead of (or behind) the state snapshot.

### Security

- **`ts-infra` — Strip credentials from URLs in API client traces:** The API client now sanitizes URLs before emitting OpenTelemetry span attributes — query string, hash, username, and password are stripped. `APIError` instances are mapped to `HTTP <status>` (or `Request timeout` for status 0); other errors get `error.name`. Prevents secrets from leaking into traces and log aggregators when an API URL embeds auth credentials.

- **`ts-infra` — Validate queue consumer config at construction:** `DBQueueConsumer` now rejects negative, non-finite, or non-integer values for `pollInterval`, `batchSize`, `maxConcurrency`, `visibilityTimeout`, `baseDelay`, `maxDelay`, and `drainTimeoutMs` with clear `RangeError` messages. Replaces silent misconfiguration that could cause infinite loops, hung consumers, or zero-throughput queues.

- **`ts-utils` — Validate cursor payloads:** `createCursor` and `parseCursor` now reject non-finite `createdAt` and negative / non-integer `offset` values with explicit `Error` messages. Previously, bad cursor data was silently dropped, which could cause pagination to loop or skip rows.

- **`ts-runtime` — Symlink-safe extension confinement:** The plugin extension loader now optionally canonicalizes paths before allowing imports. When the caller provides `realPath`, a symlink inside `baseDir` that resolves outside it (e.g. `baseDir/plugins -> /outside`) is rejected with a descriptive error. Closes the symlink-escape vector that the prior string-level `..` guard could not detect.

## [0.4.6] — 2026-07-10

### Added

- **`ts-runtime` — `DbModuleNotInstalledError` for the createDbAdapter seam:** New typed error in `packages/runtime/src/db-errors.ts` (exported from the package barrel), thrown by `nodeBunFactory.createDbAdapter` when the dynamic `import('@gobing-ai/ts-db')` fails to resolve (missing module) or resolves to an incompatible version (no `createDbAdapter` export). The original resolution error is chained via `cause`. Replaces the prior raw `MODULE_NOT_FOUND` with an actionable message that names the optional peer and the fix (`bun add @gobing-ai/ts-db` / mark `@gobing-ai/ts-db` `external` when bundling).

- **`scripts` — Pin `peerDependencies` publish-time `workspace:*` resolution:** New fixture case in `scripts/tests/workspace-deps.test.ts` asserts that a `peerDependencies` entry of `workspace:*` resolves to `^<version>` at publish time (mirroring `dependencies` / `devDependencies` / `optionalDependencies`). Pins the `DEP_FIELDS` contract — `scripts/lib/workspace-deps.ts:24` already included `peerDependencies`; the test prevents a silent drop during a future refactor.

### Changed

- **`ts-runtime` — `@gobing-ai/ts-db` is now an optional `peerDependency`:** `packages/runtime/package.json` declares `"@gobing-ai/ts-db": "workspace:*"` under `peerDependencies` with `peerDependenciesMeta.optional: true`. Consumers that call `nodeBunFactory.createDbAdapter` on Node/Bun must `bun add @gobing-ai/ts-db` themselves; the manifest no longer relies on the prior `devDependencies`-only signal that left the runtime contract undeclared (and produced a raw `MODULE_NOT_FOUND` for npm consumers). Cloudflare Workers consumers are unaffected (`hasSqlDatabase` is `false`; `D1NotConfiguredError` is still thrown). The literal specifier in `runtime-node-bun.ts` is unchanged — Bun `--compile` bundling keeps working. README §8 documents who-installs-it, bundler `external` guidance, and the typed-error failure mode.

### Documentation

- **ADR-012 addendum — optional peerDependency for cycle-forced sibling imports:** Dated addendum to ADR-012 sanctions the pattern: a literal dynamic `import()` of a sibling package that would create a manifest cycle as a regular `dependencies` entry is declared as an optional `peerDependencies` entry, with the `tsconfig` `paths` entry still tracking it for the source closure. Canonical instance: `ts-runtime` → `ts-db` via `nodeBunFactory.createDbAdapter`. Closes the ADR-012 drift surfaced by the 2026-07-10 `/sp:dev-review packages` pass (finding #4, advisory).

## [0.4.5] — 2026-07-10

### Added

- **`ts-ai-runner` — Model health probe for omp providers:** New `OmpModelProbe` issues a minimal 1-token completion request against the provider's `/v1/messages` or `/chat/completions` endpoint, returning a `ModelHealthResult` with one of `available`, `quota_exhausted`, `rate_limited`, `unavailable`, or `unknown`. Supports both Anthropic-Messages (`x-api-key` + `anthropic-version`) and OpenAI-Completions (`Bearer`) auth schemes; provider → base-url + API-style mapping is built in for `zai`, `volc`, `minimax`, and `deepseek`. Registered with the doctor for each omp provider so health checks reach the model layer.

### Changed

- **`ts-ai-runner` — Health probe routes through `ts-infra` `APIClient`:** HTTP is no longer emitted from the probe directly — `OmpModelProbe.issueRequest` constructs an `APIClient` per request and uses `rawRequest` for the HTTP call. Timeout is owned by `APIClient` (via `RequestOptions.timeout`) and surfaces as `APIError(status=0)`, which the probe maps to `"probe timed out"`. This is the first non-infra consumer of `APIClient`; tests inject `apiClientConfig` (or rely on the lazy `globalThis.fetch` resolution) rather than mutating `globalThis.fetch` directly.
- **`ts-runtime` — Remote schema fetching requires an explicit `fetch`:** `StructuredConfigLoadOptions.allowRemote` no longer implies a built-in fetch implementation. The `boundedFetch` default (which wrapped `globalThis.fetch` with an `AbortSignal.timeout`) and its `REMOTE_SCHEMA_FETCH_TIMEOUT_MS` constant have been removed. Callers that want remote `$schema` resolution must now pass `{ fetch: impl }` — typically an `APIClient.rawRequest`-backed function with their own timeouts, although the layering keeps `ts-runtime` independent of `ts-infra`. This closes the last non-`api-client.ts` `globalThis.fetch` seam in the codebase.

### Security

- **`ts-runtime` — `allowRemote` no longer auto-enables network I/O:** Removing the default fetch means config loading never reaches the network unless the caller opts in by supplying both `allowRemote: true` (or by supplying `fetch` directly) AND a fetch implementation. The previous behaviour effectively granted an unstated SSRF/DoS surface to any caller that toggled `allowRemote`. Explicit-injection is now the only path.

### Maintenance

- **`.spur/rules` — `no-globalthis-fetch` tightened to one exemption:** The rule now excludes only `packages/infra/src/api-client.ts`. The previous exemption for `packages/runtime/src/schema-validation.ts` has been removed alongside the `boundedFetch` cleanup. Any new `globalThis.fetch(` call site anywhere else under `packages/**/*.ts` will now fail `recommended-pre-check`.

## [0.4.4] — 2026-07-08

### Changed

- **`ts-rule-engine` — `tsdoc-export` accepts line comments:** The `tsdoc-export` evaluator now treats a preceding `//` line comment as valid documentation for an exported declaration, not just JSDoc `/** */` blocks. The rule description and finding message were updated to reflect the broader accepted-comment vocabulary. This loosens a previously over-strict check that flagged exports documented only with line comments.

### Fixed

- **Project rules — DDL rules align on rule-engine persistence seam:** `no-inline-ddl-outside-migrations` and `no-hand-written-ddl-for-drizzle-tables` now exclude `packages/rule-engine/src/persistence/schema.ts`, matching the existing `raw-sql-confined-to-persistence-seams` exclusion. The rule-engine's `schema.ts` is an engine-owned DDL seam (it exports `CREATE TABLE` strings for `rule_runs`/`rule_eval_runs`, mirroring `ts-dual-workflow-engine`'s `schema-sql.ts`), not a Drizzle table module — the two rules were falsely flagging it.

## [0.4.0] — 2026-06-25

### Breaking Changes

- **`ts-ai-runner` — Authentication decoupled from run-readiness:** the doctor no longer conflates liveness with authentication. `DoctorResult.usable` is now **liveness-only** (`installed && version !== null`), and `DoctorResult.authenticated` is a **tri-state** `AuthState` (`'authenticated' | 'unauthenticated' | 'unknown'`) instead of a boolean.
  - **Why:** a stale or missing auth probe previously made perfectly-runnable agents (`omp`, `opencode`, `antigravity-cli`) report `usable: false`, which routed the pipeline to a flagged-unusable pinned agent and burned ~40 min in timed-out stages.
  - **Migration:** update consumers that read `result.authenticated` as a boolean to the new `AuthState` union. The new `unknown` state is first-class — agents with no reliable auth probe report `unknown`, never a silent `false`. Code that gated execution on `usable` keeps working; code that branched on `authenticated === true/false` must handle the tri-state.

### Added

- **`ts-ai-runner` — `isAuthenticated(agent, ctx)` + `AuthState`:** auth detection is relocated to a new `agents/auth-shims.ts` module (re-exported from the package barrel). It is **off the execution critical path** — operator information only, never feeds run-readiness, and never throws. A genuinely unauthenticated agent fails at runtime with its own error. Inject a fake filesystem via `AuthContext.fileSystem` for tests.

## [0.3.21] — 2026-06-20

### Breaking Changes

- **`ts-runtime` — Deprecated FileSystem surface retired:** `NodeFileSystem`, `NodeSyncFileSystem`, `CloudflareFileSystem` classes and the `getFs()`/`setFileSystem()` global singletons have been removed from the runtime barrel. Use `createNodeFileSystem()` or `createCfFileSystem()` from their named subpaths instead. The canonical union-return `FileSystem` interface (with `rename` added) is now the only filesystem type. Utility functions (`walkDir`, `readJsonFile`, `atomicWriteFile`, etc.) accept the canonical `FileSystem` and default to `createNodeFileSystem()`.

### Added

- **`ts-rule-engine` — FileSystem injection port:** `RuleEngineOptions.fileSystem?: FileSystem` and the per-evaluation `RuleContext.fileSystem` field provide a testable DI seam. All evaluators and fixer providers now read the filesystem from context (default `createNodeFileSystem()`) instead of constructing their own `new NodeFileSystem()`. Inject a fake filesystem in tests through `new RuleEngine({ fileSystem: fakeFs })`.
- **`ts-infra` — `runCliApplication` bootstrap:** A new `runCliApplication` convenience function wraps the CLI lifecycle through `exitProcess` and `echoError`, giving CLI tools a standard bootstrap with proper exit-code handling.
- **`ts-utils` — `exitProcess` seam:** New `exitProcess` function and `ExitTarget` injection port for testable process exit in CLI applications.

### Changed

- **`ts-rule-engine` — Evaluator modules reorganized:** `file-utils.ts` has been split into focused evaluator modules, clarifying module boundaries and reducing the blast radius of future changes.
- **`ts-rule-engine` — `bundledRulesRoot()` / `listBundledRuleFiles()` now async:** These functions return `Promise<string | null>` and `Promise<string[]>` respectively, reflecting the canonical `FileSystem`'s union-return contract. Callers should `await` the result.

### Fixed

- **`ts-ai-runner` — Coding agent shims refreshed:** Detection shims updated for the latest coding agent releases, improving agent compatibility checks and doctor diagnostics.
- **`ts-runtime` — V8 function-coverage phantoms eliminated:** Evaluator classes (`PathEvaluator`, `SchemaArtifactEvaluator`, `CoverageGateEvaluator`, `ForbiddenImportEvaluator`) now have explicit constructors so V8 no longer counts compiler-synthesized defaults as uncovered functions.

## [0.3.20] — 2026-06-19

### Fixed

- **`ts-dual-workflow-engine` — Guard and condition template resolution:** Guards (state-machine driver) and conditions (transition-flow driver) now resolve `${vars.*}` templates in their options before evaluation, matching the interpolation behavior actions already had. Previously, raw un-interpolated options reached guard/condition evaluators, so shell-based guards like `spur task check ${vars.wbs}` failed with a literal bad substitution. The external transition path (`WorkflowService.requestTransition`) was fixed the same way for parity.
- **`ts-db` — Custom migration journal table names:** The embedded migration fallback path rejected custom journal table names (e.g. `my_migrations`) that the entry validator accepted, because the fallback re-validated with a tighter regex (`^__[a-z_]+$`) than the entry rule (`^[A-Za-z_]\w*$`). Both paths now use the single `validateMigrationTableName` validator, and the validated name flows through to both the file-based migrator and the embedded fallback.
- **`ts-runtime` — Async YAML config loading:** `readYamlConfig` in the Node/Bun runtime factory was synchronous but the `FileSystem` contract returns a union (sync or async). Under an async backend, `fs.exists()` was always truthy and `readFile()` returned an un-awaited Promise, causing config loading to silently break. Both calls are now properly `await`ed.

## [0.3.10] — 2026-06-10

### Added

- **`ts-infra` — EventBus auto-logging:** `EventBus` constructor accepts an optional `logger?: Logger`. On every `emit`, a `debug`-level `event.emit` log line is written before dispatch, removing the need for manual per-event logging in callers. Backward compatible — absent logger retains existing behavior.
- **`ts-dual-workflow-engine` — EventBus in ActionRunContext:** `ActionRunContext` now carries an optional `events?: EventBus<WorkflowEngineEvents>`, threaded from `WorkflowRunOptions.events` through both drivers (state-machine + transition-flow). Action runners can emit typed workflow events directly.
- **`ts-dual-workflow-engine` — HITL responder contract:** New `HitlRequest`, `HitlAnswer`, `HitlResponder`, and `HitlRequestKind` types exported from the engine package. Defines the interface downstream HITL action runners consume — no implementation ships here.
- **`ts-dual-workflow-engine` — `event.emit` builtin action:** New `EventEmitActionRunner` (`kind: 'event.emit'`, origin `'builtin'`) emits typed `workflow.custom` events with templated `name` and `payload`. Registered in `createDefaultWorkflowEngineHost()`.
- **`ts-dual-workflow-engine` — `note` emits `workflow.hitl.note`:** `NoteActionRunner` now emits a `workflow.hitl.note` event via `context.events` while remaining a no-op success. Downstream subscribers (spur CLI) decide display/notification.

### Changed

- **`ts-dual-workflow-engine` — EventBus logging dedup:** `RunLifecycle.enter()` and `recordTransition()` no longer emit redundant `logger.debug('entered'…)` / `logger.debug('transition'…)` lines — these are now covered by the EventBus auto-logging in `ts-infra`. Semantic lifecycle logs (`workflow run started/done/failed`, `action failed (continuing)`) are kept.

### Added

- **`ts-runtime` — Platform factory pattern:** New `RuntimeFactory` interface and `loadRuntimeFactory()` / `createRuntimeContextFromFactory()` APIs that auto-detect the runtime (Bun/Node vs Cloudflare Workers) and provide a unified `FileSystem` + `ProcessExecutor` + platform context seam. Shipped factories: `nodeBunFactory` and `cloudflareWorkersFactory`. Replaces the previous `getFs()`/`setFileSystem()` global swap (ADR-011, supersedes ADR-008).
- **`ts-runtime` — Split filesystem implementations:** `NodeFileSystem` (Bun/Node) and `CloudflareFileSystem` (Workers) are now first-class, individually importable modules behind a shared `FileSystem` interface with full `stat`, `realpath`, `copy`, `rename`, `mkdir` support.
- **`ts-runtime` — Platform detection helpers:** `isCloudflareWorkerRuntime()` and `_resetRuntimeFactory()` for test isolation.
- **`ts-runtime` — Expanded `ProcessExecutor` surface:** `BunSyncProcessExecutor`, `BunPipeProcessSpawner`, `NodeProcessExecutor` exported directly; richer spawn options, improved sync/pipe execution, and `findProjectRoot()` utility.
- **`ts-runtime` — Path utility consolidation:** POSIX-style path helpers (`basenamePath`, `dirnamePath`, `joinPath`, `normalizePath`, `relativePath`, `resolvePath`, `SEP`) consolidated under `ts-runtime`, eliminating all direct `node:path` usage across the workspace (ADR-011).
- **`ts-infra` — Structured event maps:** New typed event maps for DB (`DbEvents`), queue (`QueueEvents`), scheduler (`SchedulerEvents`), and API client (`ApiClientEvents`) with a unified `InfraEvents` union type. Enables typed `EventBus` subscriptions across all infra subsystems.
- **`ts-infra` — Event bus observers:** `defaultObservers` (structured console logging) and `fileObserver` (JSONL file logging) for zero-config observability on any `EventBus` channel.
- **`ts-infra` — Scheduler event emission:** Scheduler actions now emit `scheduler.job.executed`, `scheduler.job.failed`, `scheduler.job.retrying` events through the typed event map, with a new `wrapHandler` utility for observer-annotated job execution.
- **`ts-infra` — DB job queue re-export:** `@gobing-ai/ts-infra/job-queue-db` subpath now available from the main barrel for convenience.
- **`ts-rule-engine` — Observability via EventBus:** `RuleEngine.evaluate()` and `evaluateWithFixes()` accept an optional `events: EventBus<RuleEngineEvents>` parameter, emitting structured `rule.run.start/done` and `rule.eval.start/done/error` events for external monitoring (ADR-013).
- **`ts-rule-engine` — Ripgrep evaluator:** New `ripgrep` evaluator (`rg`) that shells out to `rg` with include-glob forwarding, exclude filtering, and JSON output parsing for fast content-based rule checks.
- **`ts-dual-workflow-engine` — Run lifecycle module:** New `RunLifecycle` class that instruments workflow runs with typed events (`run.start`, `node.start/done/error`, `run.done/error`) via `ts-infra` `EventBus`, enabling external monitoring and structured logging (ADR-013).
- **`ts-dual-workflow-engine` — Trust-gated extension loading:** Actions and guards can be loaded from trust-gated `ExtensionRef` entries via the shared `loadExtensionModules` from `ts-runtime/plugin`, with host-level trust validation before dynamic imports.
- **`ts-dual-workflow-engine` — Extension configuration:** `WorkflowDef` gained an `extensions` field for declaring extension modules that provide custom actions, guards, and resolvers.
- **`ts-ai-runner` — Event maps:** New `AgentEvents` and `AiRunnerProcessEvents` typed event maps for agent lifecycle observability.
- **`ts-ai-runner` — Typed message helpers:** New `messages` module with structured agent message construction utilities.

### Changed

- **`ts-runtime` — Platform APIs fully owned:** All remaining direct `node:fs`, `node:path`, `node:os`, `node:child_process`, `Bun.spawn`, `Bun.which`, and `process.env` usage across the workspace now routes through `ts-runtime` abstractions (ADR-011, enforced by `runtime-boundaries` spur rule).
- **`ts-runtime` — Context refactor:** `RuntimeContext` now carries a `RuntimeFactory`-provided platform bundle instead of standalone filesystem globals.
- **`ts-infra` — Logger hardening:** Logger implementation refactored for cleaner structured output, consistent timestamp formatting, and improved testability.
- **`ts-infra` — API client events:** API client now emits typed error events for connection failures and retries.
- **`ts-infra` — DB job queue observability:** `DBJobQueue` and `DBQueueConsumer` emit structured events for job execution, failure, and retry lifecycle.
- **`ts-infra` — Scheduler action refactor:** `SchedulerAction` wraps handlers with event emission, replacing ad-hoc logging with typed observability.
- **`ts-rule-engine` — Evaluator consolidation:** Evaluator config helpers unified with shared file-scanning utilities and consistent test-resolver fallback patterns.
- **`ts-rule-engine` — Extension loading delegates to shared plugin core:** Rule engine extension loading now delegates to `loadExtensionModules` from `ts-runtime/plugin`, removing the package-local `CapabilityRegistry` in favor of the shared registry.
- **`ts-dual-workflow-engine` — Plugin-based architecture:** Action, guard, and resolver loading refactored onto the shared plugin registry from `ts-runtime/plugin`, with host-level capability declarations.
- **`ts-dual-workflow-engine` — State machine and transition flow refactored:** Run loops emit lifecycle events, use `RunLifecycle` for structured logging, and delegate extension resolution to the plugin host.
- **`ts-ai-runner` — Post-migration cleanup:** Inlined `MessageService` pass-through into `TeamOrchestrator`; dropped dead `identityPreamble` computation in `TeamAgentProcess`; expanded test coverage for doctor, agent detection, and team orchestration.
- **`ts-ai-runner` — Package dependencies:** `ts-ai-runner` now depends on `ts-runtime` for process execution and path utilities.
- **`ts-db` — Minor cleanup:** Removed unused barrel re-exports; `EntityDao` gained internal type clarifications; embedded migration version tracking improved.
- **`ts-llm-jsonl-importer` — Safer import edge cases:** Improved checkpoint handling and hash stability for incremental imports.
- **`ts-utils` — JSDoc for all exports:** Added comprehensive JSDoc documentation to every exported entity across `access`, `api-response`, `cursor`, `date`, `errors`, `origin`, and `output` modules.
- **`docs/00_ADR.md` — Five new/revised ADRs:** ADR-011 (runtime factory pattern + path consolidation), ADR-012 (`dependencies` vs `paths` scope), ADR-013 (workflow run lifecycle observability), ADR-014 (`ts-infra` core/adapter boundary), ADR-008 (superseded by ADR-011).
- **Package READMEs updated:** `ts-runtime`, `ts-rule-engine`, `ts-dual-workflow-engine`, `ts-ai-runner`, `ts-infra` READMEs rewritten to reflect new APIs, factory pattern, and observability features.

### Fixed

- **`ts-infra` — Migration parity:** Resolved multiple migration drift issues where ts-infra exports, subpath structure, and adapter boundaries diverged from the planned architecture.
- **`ts-runtime` — Migration drift:** Fixed runtime library migration drift for filesystem, context, and process executor modules.

### Removed

- **`ts-ai-runner` — `MessageService` class removed:** Inlined into `TeamOrchestrator`; the separate `MessageService` module and its tests were deleted.
- **`ts-rule-engine` — `CapabilityRegistry` removed:** Replaced by the shared `CapabilityRegistry` from `@gobing-ai/ts-runtime/plugin`.

## [0.3.1] — 2026-06-04

### Changed

- **`ts-rule-engine` — Rule re-categorization:** Moved `tsdoc-exports` rule from `typescript/` to `quality/` category so it can run alongside `coverage-gate` in post-test checks without duplicating the full `typescript` category. The `spur-dev` preset now extends the full `quality` category instead of cherry-picking individual rule files.
- **`ts-rule-engine` — `stopOnFirst` traversal control:** `RuleEngine.evaluate()` and `evaluateWithFixes()` accept an optional `stopOnFirst?: 'error' | 'warning' | 'info'` parameter. When set, the rule loop breaks after the first rule whose findings meet/exceed the severity threshold. Undefined default preserves exhaustive evaluation.
- **`ts-dual-workflow-engine` — Per-action `onError` policy:** `ActionDef`, `StateMachineWorkflowDef`, `TransitionFlowWorkflowDef`, and `WorkflowRunOptions` gained an `onError?: 'fail' | 'continue'` field. The resolved policy follows precedence `action.onError ?? workflow.defaultOnError ?? runOptions.onError ?? 'fail'`. `'continue'` logs a non-fatal warning via `RunLifecycle.warnActionFailed()` and advances to the next node/state; `'fail'` halts (unchanged default).
- **`docs/00_ADR.md` — ADR-013 addendum:** Documents the deliberate design: severity-vocabulary aligned across engines, policy verbs distinct (`stopOnFirst` vs `onError`), no shared code, verdict stays in the consumer.

## [0.3.0] — 2026-06-02

### Added

- **`ts-rule-engine` — Bundled default rule presets:** The package now ships a `rules/` asset tree with portable `recommended` and `spur-dev` presets plus TypeScript, structure, and quality rule files. Consumers can run a working baseline ruleset without authoring local rule files first.
- **`ts-rule-engine` — Bundled rule discovery helpers:** Added `bundledRulesRoot()` and `listBundledRuleFiles()` to locate packaged rule assets and enumerate copyable preset/rule files at runtime.
- **`ts-runtime` — Sync filesystem stat support:** `SyncFileSystem` and `NodeSyncFileSystem` now expose synchronous `exists()` and `stat()` methods so synchronous package-asset discovery can stay behind the runtime abstraction.

### Changed

- **`ts-rule-engine` — Published package assets:** The npm package now includes the bundled `rules/` directory in addition to `dist`, `schemas`, `src`, and docs.
- **`ts-rule-engine` — Public exports:** The bundled-rule discovery helpers are exported from the main package barrel for direct consumer use.

### Breaking Changes

- **`ts-rule-engine` version line:** `@gobing-ai/ts-rule-engine` moves to `0.3.0` while the rest of the workspace remains on `0.2.9` in this commit range. Treat this as a rule-engine package release, not a lockstep workspace bump.

## [0.2.9] — 2026-06-02

### Added

- **`ts-ai-runner` — Team-mode primitives:** Added agent spec loading/saving, identity preamble generation, durable message service integration, long-running agent subprocess management, and a `TeamOrchestrator` for starting agents and routing persisted/live messages.
- **`ts-db` — Durable inbox persistence:** Added `InboxMessageDao`, the `inbox_messages` table, embedded migration support, and the `@gobing-ai/ts-db/inbox` subpath for inter-agent and workflow messaging.
- **`ts-runtime` — Process and path primitives:** Added sync process execution, pipe-based subprocess spawning, sync filesystem support, and runtime-portable POSIX-style path helpers.
- **`ts-utils` — Shared object/API helpers:** Added `isPlainObject`, `deepMerge`, `flattenKeys`, `deFlattenKeys`, and `toApiResponse()` for consistent object handling and domain-error-to-API-envelope mapping.
- **Project planning docs:** Added task records for rule-engine review follow-ups, evaluator seam refactoring, and team-mode primitives.

### Changed

- **`ts-infra` — Telemetry export is opt-in:** Core telemetry now instruments against the globally registered OpenTelemetry provider and no longer owns exporter setup. Node OTLP export moved to the new `@gobing-ai/ts-infra/otel-node` subpath with optional exporter peers.
- **`ts-runtime` — Runtime selection simplified:** Removed the unused `RuntimeFactory` path in favor of the existing `getFs()` / `setFileSystem()` global filesystem seam.
- **`ts-rule-engine` — Rule-file extension parity:** Rule files can now declare the same trusted `extensions` block as presets, using the existing `allowExtensions` gate. Preset override handling now deduplicates by rule id and prevents overrides from raising fix authority.
- **`ts-rule-engine` — Evaluator scanning consolidation:** Regex, forbidden-import, secrets, import-boundary, and TSDoc-export evaluators now share a single file-scanning seam with explicit loose/glob match modes, reducing duplicated file discovery logic while preserving evaluator behavior.
- **`ts-dual-workflow-engine` — Stronger workflow validation:** Workflow loading now reports field-specific schema errors, aggregates semantic validation failures, validates duplicate states/nodes and edge/transition endpoints, rejects unreachable unguarded transition ordering, and checks template references against declared vars/env/runtime namespaces.
- **`ts-llm-jsonl-importer` — Safer hashing/error surface:** Stable JSON hashing now handles `undefined` consistently, and invalid target table names raise `HistoryImportError` with structured details.
- **`ts-utils` — Runtime portability hardening:** Cursor encoding now uses web-standard base64url APIs with a length guard, output streams resolve lazily for Worker-safe imports, and timestamp parsing rejects non-finite numbers.

### Fixed

- **`ts-rule-engine`:** Malformed `LF:` / `LH:` values in lcov input no longer produce `NaN` coverage findings.
- **`ts-dual-workflow-engine`:** Runtime template built-ins and config-time reference validation now align, avoiding false validation failures for supported runtime namespaces.
- **`ts-db`:** Drizzle internals are further quarantined behind shared builder helpers, and queue/inbox DAO behavior gained focused coverage.

### Breaking Changes

- **`ts-rule-engine`:** `loadRuleFile()` now returns `{ rules, extensions }` instead of a bare rule array, matching `loadPreset()`. Existing callers should destructure `rules`.
- **`ts-infra`:** `TelemetryConfig.exporterEndpoint` / `exporterProtocol` and main-barrel exporter ownership were removed. Use BYO OpenTelemetry provider setup or import `initNodeTelemetry()` from `@gobing-ai/ts-infra/otel-node`.
- **`ts-infra`:** HTTP-server and DB-specific metric getter exports were removed from the core metric surface as part of the instrumentation/export split.

## [0.2.8] — 2026-06-01

### Added

- **`ts-runtime` — Structured config loader with JSON-schema validation:** New `loadStructuredConfig()` / `parseStructuredConfig()` read JSON or YAML and, when a file declares a top-level `$schema`, validate it against that schema before returning. Ships a dependency-free JSON Schema subset validator (`validateJsonSchema`) supporting `type`, `required`, `properties`, `additionalProperties`, `items`, `enum`, `const`, `oneOf`, `anyOf`, and `$ref`/`$defs`. Violations raise a `StructuredConfigSchemaError` carrying a structured `violations` list.
- **`ts-runtime` — Bundled package-specifier schema refs:** `$schema` can reference a schema shipped inside an installed package — e.g. `"@gobing-ai/ts-rule-engine/schemas/rule-file.schema.json"` — resolved through `node_modules` with no network access. This is the recommended, default reference style.
- **`ts-rule-engine` / `ts-dual-workflow-engine` — Bundled JSON schemas:** Each package now ships editor- and loader-usable JSON schemas under `schemas/` (`rule-file`, `preset`, `state-machine-workflow`, `transition-flow-workflow`) and exposes an optional `$schema` field on rule, preset, and workflow files.
- **`ts-runtime` — Expanded `FileSystem` surface:** `NodeFileSystem` / `CloudflareFileSystem` gain `stat`, `realpath`, `copy`, `rename`, and recursive `mkdir`, with `CloudflareFileSystem` providing a consistent unsupported-filesystem facade.
- **`ts-infra` — Database-backed job queue:** New `DBJobQueue` and `DBQueueConsumer` provide a durable, DB-persisted job queue alongside the existing in-memory queue.

### Changed

- **`ts-rule-engine` / `ts-dual-workflow-engine`:** Rule, preset, and workflow file loading now routes through `ts-runtime`'s structured config loader, honoring top-level `$schema` refs by default (opt out with `validateSchema: false`).

### Security

- **`ts-runtime` — Remote schema fetching off by default:** `http(s)://` `$schema` refs are refused unless the caller opts in via `{ allowRemote: true }` or supplies a `fetch` implementation, closing an SSRF/DoS surface for third-party-authored config files. The built-in remote fetch is time-bounded (5s). Bundled package-specifier refs remain fully local.

## [0.2.7] — 2026-06-02

### Added

- **`ts-rule-engine` — Fix pipeline:** Added rule-level fix metadata, candidate `Fix` results, `RuleEngine.evaluateWithFixes()`, and `RuleEngine.applyFixes()` for dry-run or write-mode byte-range fixes. Built-in fixers now support regex replacements, forbidden-path deletion, and generated test stubs for missing-test findings.
- **`ts-rule-engine` — Pluggable preset extensions:** Presets can now declare opt-in extension modules for resolvers, evaluators, and formatters. Extension loading is explicit via `allowExtensions: true` so preset-provided code is never imported silently.
- **`ts-rule-engine` — Test-path resolvers:** Added exported resolver implementations for TypeScript, Python, Go, and Rust test-location conventions, enabling resolver-aware missing-test checks and generated test skeletons.
- **`ts-rule-engine` — New evaluators:**
  - **Import Boundary** (`import-boundary`): Enforces architectural import and usage boundaries in-process with scoped forbidden patterns and per-boundary excludes.
  - **Schema Artifact** (`schema-artifact`): Validates JSON schema artifacts for existence, JSON validity, required title, required properties, `$defs` / `definitions`, and top-level `required`.
  - **ast-grep** (`sg`): Runs `sg` patterns with include glob forwarding, exclude filtering, and JSON output parsing.

### Changed

- **`ts-rule-engine`:** Existing regex, path, forbidden-import, secrets-scanner, test-location, TSDoc, and exit-code evaluators now return richer structured findings and fixes where applicable.
- **`ts-rule-engine`:** Rule preset loading now supports preset extension discovery, override parity, and additional edge-case validation.

### Fixed

- **`ts-rule-engine`:** Moved dynamic test fixtures out of repo-local `.tmp` directories so Bun coverage no longer instruments generated fixture modules.
- **`ts-rule-engine`:** Covered Bun/V8 implicit-constructor coverage edge cases in new evaluator and resolver classes.

## [0.2.6] — 2026-06-01

### Added

- **`ts-rule-engine` — Three new evaluators:**
  - **Coverage Gate** (`coverage-gate`): Enforces per-file line-coverage thresholds from lcov tracefiles. Supports per-file exemptions with justification, `include`/`exclude` glob scoping, and graceful degradation when no lcov file is present.
  - **Test Location** (`test-location`): Enforces test-file placement via expected and forbidden globs. Optional `requireCorrespondingTest` mode flags source files missing a conventional test counterpart (e.g., `packages/x/src/a.ts` → `packages/x/tests/a.test.ts`).
  - **TSDoc Export** (`tsdoc-export`): Scans TypeScript source files and flags exported declarations (functions, classes, types, interfaces, consts, enums) missing a preceding JSDoc comment block. Configurable per-kind with single-line and multi-line JSDoc support.
- **`ts-rule-engine` — Shared evaluator utilities:** `file-utils` module providing `discoverFiles`, `matchesGlob`, and `readWorkdirFile` for evaluator file scanning.

### Changed

- **`ts-rule-engine`:** Rule preset loader and built-in rules updated to register the three new evaluators.

## [0.2.4]

### Changed

- **`ts-db`:** Extracted inline query-builder type annotations into named type aliases (`TransactionalDb`, `SelectQuery`, `InsertBuilder`, `UpdateBuilder`, `DeleteBuilder`, `CountQuery`, `ReturningRows`) across `BaseDao`, `EntityDao`, and `QueueJobDao`. No API surface change — purely internal readability improvement.

### Breaking Changes

#### `@gobing-ai/ts-db` — Drizzle-Free Facade (v0.2.3)

The ts-db package has been rewritten into a complete facade. Drizzle ORM is now an internal
implementation detail — consumers never import it.

- **New public surface:** `createDbAdapter`, `BaseDao` (raw-tier queries: `query`, `one`, `tx` over a predicate spec), `EntityDao` (typed CRUD), `defineTable` (single-source-of-truth table → derived Zod schemas).
- **Removed:** `DbClient` interface (was a lossy drizzle wrapper with `as unknown as` casts).
- **Removed:** raw SQL escaping the DAO abstraction — all queries go through the facade.
- **Optional peers:** `drizzle-zod` + `zod` (only needed for `defineTable` validation).
- **Schema construction:** use `packages/db/src/schema/` primitives or `defineTable`.
- **Enforced:** no `@gobing-ai/ts-*` package other than `ts-db` may import `drizzle-orm` (`db-boundaries` spur rule, ADR-005).

Migration guide: replace `DbClient` with `DbAdapter`, switch raw SQL to predicate-spec queries via `BaseDao.query()`/`BaseDao.one()`, and use `defineTable` for table + Zod schema co-location.

#### Internal Dependencies: `workspace:*`

All internal `@gobing-ai/ts-*` dependencies now use the `workspace:*` protocol (ADR-002). Hand-written version ranges are banned. The publish step resolves `workspace:*` → `^<version>` at publish time (ADR-003).

### New Packages

- **`@gobing-ai/ts-ai-runner`** — Coding-agent command shims, detection heuristics, doctor checks, and prompt execution for Bun/Node CLIs.
- **`@gobing-ai/ts-rule-engine`** — Constraint rule schemas, preset loading, evaluator orchestration, and result formatting. Powers the `spur` quality gate.
- **`@gobing-ai/ts-dual-workflow-engine`** — Standalone workflow runtime combining state-machine and transition-flow engines. Owns definition loading, validation, variable resolution, action execution, persistence schema, and driver loops.
- **`@gobing-ai/ts-llm-jsonl-importer`** — Generic JSONL importer for LLM agent history files. Handles schema validation, source definitions, content redaction, hash-based deduplication, and checkpointed incremental imports.

### Added

- **`ts-db`:** `defineTable` — single-source-of-truth table definition with opt-in Zod validation (DAO `validate` option).
- **`ts-db`:** Raw-tier query methods on `BaseDao` — `query()`, `one()`, `tx()` operating over a drizzle-free predicate/order query spec.
- **`ts-db`:** `upsert`, `createMany`, composite-PK support in `EntityDao`.
- **`ts-db`:** `QueueJobDao` persistence.
- **Build:** Cross-package `paths` aliases so `tsc` typechecks against live sibling source (ADR-004).
- **Quality:** `spur` rule presets (`recommended`, `spur-dev`) enforcing architecture invariants: drizzle containment, DB boundaries, runtime/output/http boundaries (ADR-006).
- **Docs:** Architecture Decision Record (`docs/00_ADR.md`) — authoritative source for workspace design, versioning, dependency protocol, and facade decisions.
- **Agent contract:** `AGENTS.md` + `CLAUDE.md` + `GEMINI.md` for AI coding agent guidance.

### Fixed

- **`ts-dual-workflow-engine`:** Updated test `DbAdapter` mock for ts-db 0.2.0 compatibility.
- **`ts-llm-jsonl-importer`:** Reset JSONL import checkpoints in full mode to prevent stale state.
- **`ts-rule-engine`:** Hardened rule evaluator edge cases.

### Changed

- **Build:** `bump-ver` now discovers publishable workspaces dynamically — new packages need only the manifest, no script edits.
- **Build:** Root `build`, `typecheck`, and Bun smoke imports automatically discover workspaces.
- **Build:** Publish triggers from a single aggregate `@gobing-ai/ts-libs-v<version>` tag (lockstep).
- **Tooling:** Build/release automation consolidated behind `scripts/builder.ts` with shared constants and helpers.

---

## [0.1.5] — 2026-05-29

- **CI** — serialize Publish runs with a `concurrency` group and treat "already published" as a clean skip.
- **CI** — pin npm to `^11.5.1` (was `@latest`) in the publish workflow.
- **Tooling** — `bump-ver` pre-checks remote tags and npm for target version, scopes release commit to manifests + changelog + lockfile.
- **Docs** — release guide and README aligned with current tag-triggered, lockstep flow.

## [0.1.4] — 2026-05-29

- **CI** — fixed tag-trigger chain: corrected tag glob to `**-v*`, push tags individually (GitHub skips runs when >3 tags pushed at once), ensure tagged commit reachable from `main`.

## [0.1.3] — 2026-05-29

- **Tooling** — added `bump-ver` and `drop-tags` scripts (dynamic workspace discovery).
- **Tooling** — `bump-ver` now prints a `chore(release):` commit.

## [0.1.2] — 2026-05-29

- **CI** — fixed Publish workflow tag trigger so pushing `*-v<version>` publishes automatically.

## [0.1.1] — 2026-05-29

- **CI** — build before lint/typecheck so cross-package type imports resolve on clean checkout.
- **CI** — bumped `actions/checkout` and `actions/setup-node` to v6.
- **Tests** — made `resolveProjectPath` test portable.

## [0.1.0] — 2026-05-29

Initial public release.

- **`@gobing-ai/ts-utils`** — zero-dependency utilities: access control, API responses, cursor pagination, dates, errors, origins, output.
- **`@gobing-ai/ts-runtime`** — runtime abstractions (Bun / Node / Cloudflare Workers): config, context, filesystem, process executor.
- **`@gobing-ai/ts-db`** — Drizzle ORM layer: adapters (Bun SQLite, Cloudflare D1), DAOs, schema builders, migrations.
- **`@gobing-ai/ts-infra`** — infrastructure: API client, event bus, job queue, scheduler, logger, OpenTelemetry telemetry.

[0.4.69]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.68...@gobing-ai/ts-libs-v0.4.69
[0.4.23]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.22...@gobing-ai/ts-libs-v0.4.23
[0.4.20]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.19...@gobing-ai/ts-libs-v0.4.20
[0.4.18]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.16...@gobing-ai/ts-libs-v0.4.18
[0.4.15]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.14...@gobing-ai/ts-libs-v0.4.15
[0.4.12]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.11...@gobing-ai/ts-libs-v0.4.12
[0.4.11]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.10...@gobing-ai/ts-libs-v0.4.11
[0.4.6]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.5...HEAD
[0.4.5]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.4...@gobing-ai/ts-libs-v0.4.5
[0.4.4]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.4.3...@gobing-ai/ts-libs-v0.4.4
[0.3.20]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.3.19...HEAD
[0.3.1]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.3.0...@gobing-ai/ts-libs-v0.3.1
[0.3.0]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.9...@gobing-ai/ts-libs-v0.3.0
[0.2.9]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.8...@gobing-ai/ts-libs-v0.2.9
[0.2.8]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.7...@gobing-ai/ts-libs-v0.2.8
[0.2.7]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.6...@gobing-ai/ts-libs-v0.2.7
[0.2.6]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.5...@gobing-ai/ts-libs-v0.2.6
[0.2.4]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.2.3...@gobing-ai/ts-libs-v0.2.4
[0.1.5]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.1.4...@gobing-ai/ts-libs-v0.1.5
[0.1.4]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.1.3...@gobing-ai/ts-libs-v0.1.4
[0.1.3]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.1.2...@gobing-ai/ts-libs-v0.1.3
[0.1.2]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.1.1...@gobing-ai/ts-libs-v0.1.2
[0.1.1]: https://github.com/gobing-ai/ts-libs/compare/@gobing-ai/ts-libs-v0.1.0...@gobing-ai/ts-libs-v0.1.1
[0.1.0]: https://github.com/gobing-ai/ts-libs/releases/tag/@gobing-ai/ts-libs-v0.1.0
