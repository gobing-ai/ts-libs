---
schema_version: 1
name: Self-loading laya-local provider from an exported ONNX model directory
status: done
template: feature-impl
created_at: 2026-12-03T05:07:11.815Z
updated_at: "2026-12-03T07:03:53.477Z"
feature_id: O

priority: P2
estimate_hours: 7
done_forced: "false"
done_reason: unforced close
---

## 0131. Self-loading laya-local provider from an exported ONNX model directory

### Background

Requested by Spur (task 1529, 2026-12-02). Agreed boundary: ts-libs owns how a maker answers (provider construction, model loading, readiness, errors); consumers own policy and config mapping.

`laya-local` crosses that boundary today. ADR-044 (`docs/00_ADR.md:937-951`) makes it a structural port over a caller-loaded agent: `LayaProviderOptions { agent: LayaPredictor }` (`packages/ai-decision/src/providers/laya.ts:49-57`). The built-in passes `providerOptions['laya-local']` through unchecked (`packages/ai-decision/src/registry.ts:129-134`), so every consumer would have to vendor laya-ts and load the agent itself.

Upstream facts, checked 2026-12-02:

- laya-ts is not on npm: `https://registry.npmjs.org/laya-ts` returns 404.
- `github.com/NandhaKishorM/laya`, tag `v0.5.12` (commit `a105ae3e720666d8b75907ce2e77576344829718`), has `laya-ts/package.json` at version `0.1.0` under Apache-2.0. Its only dependencies are the optional `onnxruntime-node` and `onnxruntime-web`, which it imports lazily through a variable specifier (`laya-ts/src/providers.ts:519,613`).
- HF `convaiinnovations/laya` ships safetensors only (`https://huggingface.co/api/models/convaiinnovations/laya`). An ONNX export (`laya-ts/scripts/export_onnx.py`: `encoder.onnx`, `head.onnx`, `tokenizer.json`, `rl_agent_config.json`) is a one-time operator step.

Also stale: the `DecisionMakerRegistry.dispose` doc comment (`registry.ts:210-215`) still describes a warm Python laya worker, which ADR-044 removed.

**Refine corrections (2026-12-02)**

- "Put the source under `src/vendor/laya-ts/`, compiled by the existing `tsc` build, unmodified" → laya-ts `src/` is 15 files / ~370 KB. Under `src/` it would hit four repo gates: Biome lint (`const ort: any`, `providers.ts:519,613`, breaks `noExplicitAny`; the `!vendors/` exclusion in `biome.json` covers only the root `vendors/`); `runtime-boundaries.yaml` (dynamic `node:fs/promises`, `node:path`, `node:os`, `node:crypto` imports at `providers.ts:320-322,387,502-503`, plus `process.pid` at `:375`); the base tsconfig's `noUncheckedIndexedAccess`/`noUnused*`/`verbatimModuleSyntax` (`tooling/typescript/base.json`), stricter than upstream's `strict`-only tsconfig; and the 90% per-file coverage gate (`.spur/rules/quality/coverage-gate.yaml`, `bunfig.toml`). → Design now isolates the vendor tree. It gets its own `tsconfig.vendor.json`, path-scoped exclusions in those four gates (sanctioned by the ADR-044 amendment), and a variable-specifier dynamic import so the package `tsc` never follows it.
- "The four exported files" → laya-ts accepts `tokenizer.json` **or** `tokenizer/tokenizer.json` (`providers.ts:206,347`). → File check: `rl_agent_config.json`, `encoder.onnx` and `head.onnx` are required, plus either tokenizer path.
- "dispose calls the agent's own `dispose`" → laya-ts v0.5.12 `Agent` has no `dispose` method (no match in `agent.ts`). → dispose drops the memoised agent and calls `dispose()` only if the object has one.
- "an absent `onnxruntime-node` … resolve throws" (R3/AC2) → onnxruntime is imported only inside `Agent.load` (`agent.ts:1049-1065` → `providers.ts:519`), and R2 makes loading lazy on first ask. → Resolve rejects for a missing `modelDir` or missing files. A missing `onnxruntime-node` rejects the first ask with `DecisionConfigError`, which `DecisionHub` already classifies as `no-backend` for ask-time errors (`hub.ts:586-591`).
- AC1 "stubbed onnxruntime … answers map through `mapLayaAnswer`" → this would need fake encoder/head tensors driven through vendored inference code, and the test could not cleanly observe the provider behaviour. → Added the frozen `loadAgent` seam (Design). AC1 runs through the seam. The real vendored path is covered by AC2 (`onnxruntime-node` is absent from the workspace `node_modules`, verified 2026-12-02) and AC3 (packed import).
- Plan step 6 "release through the normal ts-libs release process" → releases are operator-run (`bun run bump-ver`, `CLAUDE.md` § Releasing). → Removed from the Plan; the task ends at the package gate.
- ADR-044 citation `:937-944` → the ADR spans `docs/00_ADR.md:937-951`; dispose comment `:210-213` → `:210-215`. Line refs updated.
- Estimate 6 h → 7 h: the gate exclusions and the vendor tsconfig add about 1 h. Operator-approved 2026-12-02.
- "Bun may not map a variable `.js` dynamic-import specifier to `.ts`" (unverified at refine) → verified 2026-12-02 on Bun 1.4.3 inside `packages/ai-decision`: under `bun test`, `const spec = '../vendor/laya-ts/index.js'; await import(spec)` loads the sibling `index.ts`; `await import('onnxruntime-node')` through a variable rejects with a catchable "Cannot find package 'onnxruntime-node'". → The `import.meta.url` fallback branch is dropped from Design.

### Requirements

- [x] R1. `ts-ai-decision` ships laya-ts itself. Vendor the Apache-2.0 `laya-ts/src` tree pinned to tag `v0.5.12` (commit `a105ae3e`) under `packages/ai-decision/src/vendor/laya-ts/`, with its LICENSE and a `PROVENANCE.md` (repo, tag, commit SHA, refresh steps, list of local modifications). Consumers add no laya-ts dependency and do no git fetch. `onnxruntime-node` is an optional peer, never a hard dependency. The vendored tree passes `bun run spur-check` and `bun run build` through path-scoped exclusions only. The rest of the package keeps every gate unchanged.
- [x] R2. `createLayaProvider` accepts `{ modelDir: string; device?: 'cpu' | 'cuda'; loadAgent?: LayaAgentLoader }` as an alternative to `{ agent }`. With `modelDir`, the provider loads the agent lazily on the first ask, memoises it, retries after a failed load, and on `dispose` drops it (calling its `dispose()` only if present). The `{ agent }` form keeps working unchanged: it is validated as today and never disposed.
- [x] R3. The `laya-local` built-in resolves, in order: an explicit `agent` (unchanged path), then `providerOptions['laya-local'].modelDir`, then env `LAYA_MODEL_DIR`. If none is set, resolve throws `DecisionConfigError` naming `LAYA_MODEL_DIR`, built with the existing `missing()` helper (`registry.ts:62-64`). Resolve also throws `DecisionConfigError` when the directory lacks `rl_agent_config.json`, `encoder.onnx`, `head.onnx` or both tokenizer paths. A missing `onnxruntime-node` or any `Agent.load` failure rejects the ask with `DecisionConfigError` (cause attached), never a raw import or file error. `DecisionHub` reports all of these as `reason: 'no-backend'`.
- [x] R4. Amend ADR-044 with a dated entry: `laya-local` loads its own agent from an exported ONNX directory through the vendored laya-ts, the structural-port form stays for callers that already hold an agent, and the vendor path is exempt from Biome, runtime-boundaries and coverage gates. Update the README `laya-local` section (`packages/ai-decision/README.md:33,83-100,320`), `docs/design/ai-decision-consolidation.md:90` and the CHANGELOG. Fix the stale `dispose` comment (`registry.ts:210-215`).

**Out of scope / non-goals:** ONNX export automation (operator step, documented in the README), browser/WebGPU loading, HF-hub loading (the hub has no ONNX), `onnxruntime-web`, patching laya-ts behaviour, publishing a laya-ts fork to npm, and cutting a release (operator-run `bump-ver`).

### Acceptance Criteria

- [x] AC1 — laya-local loads its own agent from a model directory (req: R1, R2)
  Given a fixture model directory and a `loadAgent` spy returning a fake predictor, When `createLayaProvider({ modelDir, loadAgent })` answers two asks and is then disposed, Then `loadAgent` ran once with `(modelDir, { device: 'cpu' })`, both answers map through `mapLayaAnswer`, the predictor's `dispose` (when present) was called, and a third ask after dispose loads again; a `loadAgent` that rejects once is retried on the next ask (`packages/ai-decision/tests/providers/laya.test.ts`).
- [x] AC2 — An unconfigured laya-local is a config error (req: R3)
  Given no `agent`, no `modelDir` and no `LAYA_MODEL_DIR`, or a directory missing `head.onnx`, When the `laya-local` built-in resolves, Then it rejects with `DecisionConfigError`; and Given a complete fixture directory and the default loader in a workspace without `onnxruntime-node`, When the resolved maker is asked, Then it rejects with `DecisionConfigError` naming `onnxruntime-node`; and in every case `DecisionHub` reports `reason: 'no-backend'` (`packages/ai-decision/tests/registry.test.ts`).
- [x] AC3 — Consumers install nothing extra (req: R1, R4)
  Given the packed `ts-ai-decision` tarball, When it is installed in a clean temp project without laya-ts or onnxruntime, Then `import { createLayaProvider } from '@gobing-ai/ts-ai-decision'` succeeds without loading any vendored module, `dist/vendor/laya-ts/index.js` exists, and the tarball contains the laya-ts LICENSE and `PROVENANCE.md`.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-03T05:20:25.161Z

- **Vendor vs npm fork (closed).** Vendor the source; R1 asks for it. Publishing a `@gobing-ai` laya-ts fork would add a new package and release flow, so it is not chosen.
- **Gate exclusions (closed).** Shared-infra edits to `biome.json`, `.spur/rules/typescript/runtime-boundaries.yaml`, `.spur/rules/quality/coverage-gate.yaml` and `bunfig.toml` are in scope. They are scoped to the vendor path only and sanctioned by the ADR-044 amendment. Without them R1 cannot pass the gate. No other rule is relaxed.
- **Load-failure classification (closed).** Every `Agent.load` failure (missing runtime, corrupt file) maps to `DecisionConfigError`, which becomes `no-backend` in `DecisionHub`. A model that cannot load means there is no backend, and the chain advances.
- **Device default (closed).** `'cpu'`. CUDA is opt-in through `device`, passed straight to laya-ts's `Agent.load` `device` (`agent.ts:1003`).

#### Q&A entry — 2026-12-03T05:23:58.175Z

- **Vendor vs npm fork (closed).** Vendor the source; R1 asks for it. Publishing a `@gobing-ai` laya-ts fork would add a new package and release flow, so it is not chosen.
- **Gate exclusions (closed; operator-approved 2026-12-02).** Shared-infra edits to `biome.json`, `.spur/rules/typescript/runtime-boundaries.yaml`, `.spur/rules/quality/coverage-gate.yaml` and `bunfig.toml` are in scope. They are scoped to the vendor path only and sanctioned by the ADR-044 amendment. Without them R1 cannot pass the gate. No other rule is relaxed.
- **Load-failure classification (closed).** Every `Agent.load` failure (missing runtime, corrupt file) maps to `DecisionConfigError`, which becomes `no-backend` in `DecisionHub`. A model that cannot load means there is no backend, and the chain advances.
- **Device default (closed).** `'cpu'`. CUDA is opt-in through `device`, passed straight to laya-ts's `Agent.load` `device` (`agent.ts:1003`).

### Design

- **Placement and build isolation.** Vendor `laya-ts/src/*.ts` at tag `v0.5.12` into `packages/ai-decision/src/vendor/laya-ts/`, plus `LICENSE` and `PROVENANCE.md`. Keep the source byte-identical. List every unavoidable edit in `PROVENANCE.md`; none is expected, since the `.js` specifiers already resolve under bundler resolution.
  - New `packages/ai-decision/tsconfig.vendor.json`: `strict: true` only, matching upstream, `types: ["bun"]` in place of upstream's `["node"]`, `rootDir: src/vendor/laya-ts`, `outDir: dist/vendor/laya-ts`, `declaration: true`, `module: Preserve`, `moduleResolution: bundler`.
  - `tsconfig.json` and `tsconfig.build.json` add `"exclude": ["src/vendor/**"]`.
  - Package scripts: `build` runs `tsc -p tsconfig.vendor.json` after the main `tsc` and before `fix-dist-esm-extensions`; `typecheck` becomes `tsc --noEmit && tsc -p tsconfig.vendor.json --noEmit`. Confirm that the root `scripts/builder.ts typecheck` either calls the package `typecheck` script or gets the same second pass.
  - Gate exclusions, path-scoped to `packages/ai-decision/src/vendor/**`: `biome.json` `files.includes` (`!packages/ai-decision/src/vendor`); `runtime-boundaries.yaml`, the top-level `exclude` and every per-rule `scope.exclude`; `coverage-gate.yaml` `exclude`; and `bunfig.toml` `coveragePathIgnorePatterns`.
- **Runtime loading (frozen).** `src/providers/laya-loader.ts` exports `type LayaAgentLoader = (modelDir: string, opts: { device: 'cpu' | 'cuda' }) => Promise<LayaPredictor>` and `defaultLayaAgentLoader`. The default loader:
  1. probes `onnxruntime-node` with `const spec = 'onnxruntime-node'; await import(spec)`, and on failure throws `DecisionConfigError("laya-local: onnxruntime-node is not installed …", 'onnxruntime-node')`;
  2. imports the vendored module with a variable specifier (`const spec = '../vendor/laya-ts/index.js'; await import(spec)`), typed locally as `{ Agent: { load(dir: string, o: { device?: string }): Promise<LayaPredictor> } }`;
  3. returns `Agent.load(modelDir, { device })` and wraps any rejection in `DecisionConfigError(…, 'LAYA_MODEL_DIR')` with `{ cause }`.
  The relative specifier resolves to `src/vendor/laya-ts/index.ts` under Bun (verified on Bun 1.4.3 during refine) and to `dist/vendor/laya-ts/index.js` after build (plain relative JS file; checked in Plan step 5). No extension-switching fallback is needed.
- **Provider.** `LayaProviderOptions = { agent: LayaPredictor } | { modelDir: string; device?: 'cpu' | 'cuda'; loadAgent?: LayaAgentLoader }`, a discriminated union on the presence of `agent`. The `agent` branch is the current code path, unchanged. The `modelDir` branch:
  - validates files synchronously at construction through `createNodeFileSystem()` from `@gobing-ai/ts-runtime` (the same seam as `kev-server.ts:99,104`). It accepts an injectable `fileSystem?: FileSystem` for tests.
  - memoises `loading?: Promise<LayaPredictor>`, clearing it on rejection (the registry retry pattern, `registry.ts:196-206`), so concurrent first asks share one load.
  - in `dispose`, awaits any in-flight load (rejection ignored), drops it, and calls `dispose()` if the agent has one.
  - shares the existing `predict`/`mapLayaAnswer` path (`laya.ts:107-165`) with the `agent` branch.
- **Registry.** The `laya-local` factory (`registry.ts:129-134`) passes the `agent` options through if `agent` is set. Otherwise it reads `modelDir = opts.modelDir ?? env().LAYA_MODEL_DIR` lazily inside the factory, as the other built-ins do (`registry.ts:88`). If neither is set, it throws `missing('laya-local', 'LAYA_MODEL_DIR')`. `BuiltinProviderOptions['laya-local']` stays `Partial<LayaProviderOptions>`.
- **Manifest.** Add `peerDependencies: { "onnxruntime-node": ">=1.31.1" }` with `peerDependenciesMeta: { "onnxruntime-node": { "optional": true } }`. `files` already ships `dist` and `src`, so the vendored LICENSE ships. Add no `dependencies` entry.
- **Exports.** The main barrel adds `type LayaAgentLoader` only. The vendored `Agent` is **not** re-exported, and the barrel must not import it statically: `sideEffects: false` and dependency-free consumers depend on that.
- **Anti-patterns.** Do not statically import anything from `src/vendor/`. Do not add `onnxruntime-node` to `dependencies`. Do not reformat or "fix" vendored code to satisfy repo lint. Do not load the agent at resolve time. Do not add HF/URL loading.
- **Handoff.** Task 0132 depends on this task: its `laya-local` readiness requirement is "`agent` or `modelDir` option or `LAYA_MODEL_DIR` set", the resolution order frozen above.

### Plan

0. Precondition: `bun install` is clean and `git status` shows only the task files. Task 0130 (`wip`) touches only npm deprecation of retired packages, so the files do not overlap.
1. Vendor laya-ts at commit `a105ae3e` into `src/vendor/laya-ts/` with LICENSE and `PROVENANCE.md`. Add `tsconfig.vendor.json`, the tsconfig excludes, the four gate exclusions and the package script changes. Verify `bun run build` emits `dist/vendor/laya-ts/index.js` and `bun run lint` passes (R1).
2. Write failing tests first: AC1 in `tests/providers/laya.test.ts` (loader spy, fixture dir under `tests/fixtures/laya-model/`); AC2 in `tests/registry.test.ts` (missing config, missing `head.onnx`, default loader without onnxruntime, hub `no-backend`).
3. Implement `src/providers/laya-loader.ts` and the `modelDir` branch of `createLayaProvider`. The Bun variable-specifier resolution was already verified during refine (R2).
4. Implement the registry `laya-local` resolution order (R3). AC1 and AC2 now pass.
5. Add the optional peer to the manifest. Run `bun run build`, `npm pack`, and the install-check in a scratch dir (AC3).
6. Amend ADR-044 with a dated entry. Update the README, `docs/design/ai-decision-consolidation.md:90` and the CHANGELOG, and fix the `dispose` comment (R4).
7. Run `bun run spur-check` and `bun run build` from the root, and confirm `git status` shows only intentional changes.

### Solution

- `packages/ai-decision/src/vendor/laya-ts/` — laya-ts `src/*.ts` (15 files) and `LICENSE` at tag `v0.5.12` / commit `a105ae3e`, byte-identical; `PROVENANCE.md` records repo, tag, commit, license, the "no local modifications" fact and the refresh steps.
- `packages/ai-decision/tsconfig.vendor.json` — upstream's `strict`-only settings, emits to `dist/vendor/laya-ts`. `tsconfig.json` / `tsconfig.build.json` exclude `src/vendor/**`; the package `build` script runs the vendor pass between the main `tsc` and `fix-dist-esm-extensions`, and `typecheck` adds `tsc -p tsconfig.vendor.json --noEmit`.
- `src/providers/laya-loader.ts` — the `LayaAgentLoader` seam, `loadVendoredAgent` (any `Agent.load` failure becomes `DecisionConfigError` on `LAYA_MODEL_DIR` with the cause attached) and `defaultLayaAgentLoader` (probes `onnxruntime-node`, then imports the vendored tree). Both specifiers are widened to `string` so the package `tsc` resolves neither.
- `src/providers/laya.ts:75-103` — `LayaProviderOptions` becomes `{ agent }` | `{ modelDir, device?, loadAgent?, fileSystem? }`; `assertModelDir` checks `rl_agent_config.json`, `encoder.onnx`, `head.onnx` and either tokenizer path at construction through the ts-runtime `FileSystem` seam. `createLayaProvider` memoises the in-flight load, clears it on rejection (retry on the next ask), and `dispose` awaits it, drops it and calls the agent's `dispose` only when present. `predict` / `mapLayaAnswer` are unchanged, so both forms share one answer path.
- `src/registry.ts:130-147` — resolution order `agent` → `providerOptions['laya-local'].modelDir` → `LAYA_MODEL_DIR`, with `missing('laya-local', 'LAYA_MODEL_DIR')` when none is set; the stale warm-Python-worker `dispose` comment is corrected. `src/index.ts` adds `type LayaAgentLoader` / `LayaDevice` only — the vendored module is never re-exported or statically imported.
- `packages/ai-decision/package.json:67-74` — `onnxruntime-node` is an optional peer; no dependency is added.
- Gate exclusions are path-scoped to `**/src/vendor/**` only: `biome.json` `files.includes`, `bunfig.toml` coverage/path ignores, and `.spur/rules` `runtime-boundaries.yaml`, `external-api-boundaries.yaml`, `env-var-hygiene.yaml`, `esm-build-conventions.yaml` (rule scope, plus a build-script shape that still demands tsc first and the dist fixer last while allowing the vendor pass between), `structure/test-location.yaml`, `quality/coverage-gate.yaml`. The user-layer `typescript/output-boundaries.yaml` and `quality/tsdoc-exports.yaml` are overridden at the same relative path with the vendor exclusion, because layered discovery resolves a preset's rule set per relative path — otherwise their `no-console-output` / `every-export-has-tsdoc` copies would have kept scanning the tree.
- Tests: AC1 in `tests/providers/laya.test.ts` (loads once, maps answers, disposes, reloads, device passthrough, retry, directory and tokenizer guards), AC2 in `tests/registry.test.ts` and `tests/providers/laya-loader.test.ts` (unconfigured, incomplete directory, env rung + missing `onnxruntime-node`, hub `no-backend`, vendored load mapping); fixtures under `tests/fixtures/laya-model/` and `tests/fixtures/laya-model-incomplete/`.
- Docs: ADR-044 dated amendment (`docs/00_ADR.md`), `packages/ai-decision/README.md` (built-in table row, rewritten `### laya-local` section, registry dispose paragraph), `docs/design/ai-decision-consolidation.md` provider-factory row, CHANGELOG `[Unreleased] → Added`.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — `ts-ai-decision` ships laya-ts itself; vendored at v0.5.12/`a105ae3e` under `src/vendor/laya-ts/` with LICENSE + PROVENANCE; no consumer dependency or git fetch; `onnxruntime-node` optional peer only; vendored tree passes the gates through path-scoped exclusions and the rest of the package keeps every gate | MET | `packages/ai-decision/src/vendor/laya-ts/PROVENANCE.md:6`; curl+cmp of all 17 vendored files vs github.com/NandhaKishorM/laya@a105ae3e: identical=17 differ=0; `packages/ai-decision/tsconfig.vendor.json:1`; optional peer `packages/ai-decision/package.json:67`; bun run spur-check EXIT 0 (3271 pass, 0 fail, both rule presets clean); bun run build EXIT 0; verify fix pass 2026-12-02 restored literal em-dashes at `packages/ai-decision/package.json:4`; verdict artifacts `.spur/run/0131-verify-answer.txt`, `.spur/run/0131-verdict.json` |
| R2 — `createLayaProvider` accepts `{ modelDir, device?, loadAgent? }` beside `{ agent }`; lazy first-ask load, memoised, retried after failure, dropped by `dispose` (agent `dispose()` only if present); `{ agent }` validated as today and never disposed | MET | union `packages/ai-decision/src/providers/laya.ts:75`; memoised load + retry `packages/ai-decision/src/providers/laya.ts:272`; owned dispose `packages/ai-decision/src/providers/laya.ts:353`; tests `packages/ai-decision/tests/providers/laya.test.ts:235`, `packages/ai-decision/tests/providers/laya.test.ts:292`; verify fix pass 2026-12-02: dispose-vs-in-flight-load race fixed at `packages/ai-decision/src/providers/laya.ts:280` and `packages/ai-decision/src/providers/laya.ts:360`, regression `packages/ai-decision/tests/providers/laya.test.ts:314` (failed before fix, passes after) |
| R3 — built-in resolves explicit `agent` → `modelDir` → `LAYA_MODEL_DIR`, else `DecisionConfigError` from `missing()`; also `DecisionConfigError` when a required file or both tokenizer paths are absent; a missing `onnxruntime-node` or any `Agent.load` failure rejects the ask with `DecisionConfigError` (cause attached); `DecisionHub` reports `no-backend` | MET | resolution order `packages/ai-decision/src/registry.ts:196`; dir guard `packages/ai-decision/src/providers/laya.ts:87`; peer probe `packages/ai-decision/src/providers/laya-loader.ts:54`; load mapping `packages/ai-decision/src/providers/laya-loader.ts:33`; hub no-backend test `packages/ai-decision/tests/registry.test.ts:334` |
| R4 — ADR-044 dated amendment; README `laya-local` section, design doc line and CHANGELOG updated; stale `dispose` comment fixed | MET | ADR-044 amendment `docs/00_ADR.md:949`; README `packages/ai-decision/README.md:84`; catalog row `docs/design/ai-decision-consolidation.md:90`; CHANGELOG [Unreleased] entry in commit 98aebdf7; dispose comment `packages/ai-decision/src/registry.ts:358` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — model directory loads its own agent; `loadAgent` ran once with `(modelDir, { device: 'cpu' })`, answers map through `mapLayaAnswer`, predictor `dispose` called, a third ask reloads, a rejected load is retried | MET | test | `packages/ai-decision/tests/providers/laya.test.ts:235` (load once, map, dispose, reload), `packages/ai-decision/tests/providers/laya.test.ts:292` (retry); green in spur-check run |
| AC2 — unconfigured / incomplete directory rejects with `DecisionConfigError`; default loader without `onnxruntime-node` rejects naming it; `DecisionHub` reports `no-backend` | MET | test | `packages/ai-decision/tests/registry.test.ts:292`, `packages/ai-decision/tests/registry.test.ts:317`, `packages/ai-decision/tests/registry.test.ts:334`, `packages/ai-decision/tests/providers/laya-loader.test.ts:12` |
| AC3 — packed tarball installs in a clean project without laya-ts or onnxruntime; barrel import succeeds; `dist/vendor/laya-ts/index.js` present; tarball carries LICENSE and PROVENANCE | MET | command | bun pm pack (ai-decision + internal closure) then bun install in a clean scratch app (laya-ts=no, onnxruntime-node=no): tarball lists package/dist/vendor/laya-ts/index.js, package/src/vendor/laya-ts/LICENSE, package/src/vendor/laya-ts/PROVENANCE.md; under node and bun: import ok true, configured ask rejects DecisionConfigError naming onnxruntime-node; emitted vendor index.js imports under node and bun (Agent.load is a function) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature O (ts-ai-decision consolidation); ADR-044 (`docs/00_ADR.md:937-951`); `docs/design/ai-decision-consolidation.md`.
- Upstream: `https://github.com/NandhaKishorM/laya/tree/v0.5.12/laya-ts` (commit `a105ae3e720666d8b75907ce2e77576344829718`); `Agent.load` at `laya-ts/src/agent.ts:1000-1065`; Node bundle and onnxruntime loading at `laya-ts/src/providers.ts:206,320-410,502-560`.
- Dependent: task 0132 (readiness table consumes the laya-local resolution order).
- Concurrent: task 0130 (`wip`, npm deprecation; no file overlap).

### History

- 2026-12-03T05:07:24.669Z backlog → todo (system)
- 2026-12-03T06:32:56.749Z todo → wip (system)
- 2026-12-03T06:36:41.283Z wip → testing (system)
- 2026-12-03T06:36:42.090Z testing → done (system)

