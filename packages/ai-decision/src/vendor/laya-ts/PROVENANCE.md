# Vendored `laya-ts`

`packages/ai-decision/src/vendor/laya-ts/` is a byte-identical copy of `laya-ts/src` from an
upstream repository that is **not published to npm** (task 0131, ADR-044 amendment).

| Field | Value |
| --- | --- |
| Upstream repo | https://github.com/NandhaKishorM/laya |
| Package inside the repo | `laya-ts/` (package version `0.1.0`) |
| Tag | `v0.5.12` |
| Commit | `a105ae3e720666d8b75907ce2e77576344829718` |
| License | Apache-2.0 (`LICENSE` alongside this file, copied from `laya-ts/LICENSE`) |
| Copied | `laya-ts/src/*.ts` (15 files) + `laya-ts/LICENSE` |

## Local modifications

**None.** The copied `.ts` files differ from upstream only by being in this directory:

- Upstream imports use `.js` specifiers (`import { Agent } from "./agent.js"`). They resolve to the
  sibling `.ts` files under this repo's `moduleResolution: bundler` / `module: Preserve` and are
  emitted unchanged, so no rewriting was needed.
- `onnxruntime-node` is imported through a variable specifier upstream (`providers.ts:519`), so this
  package never resolves it at build or load time. It stays an **optional peer** of
  `@gobing-ai/ts-ai-decision`; nothing here depends on it.

Any future edit to a vendored file **must** be listed here with its reason, because the vendored
tree is exempt from Biome, `runtime-boundaries` and the coverage gate (see the ADR-044 amendment).
Everything outside `src/vendor/` keeps every gate unchanged.

## Refresh steps

1. Fetch the tag and check the commit still matches the table above:
   `curl -sL https://codeload.github.com/NandhaKishorM/laya/tar.gz/<commit> | tar -xz --strip-components=1`
2. Copy `laya-ts/src/*.ts` over `packages/ai-decision/src/vendor/laya-ts/` and `laya-ts/LICENSE` over
   the local `LICENSE`.
3. Update the table above (tag, commit, package version) and re-check
   `packages/ai-decision/src/providers/laya-loader.ts`: it types the one surface it uses
   (`Agent.load(modelDir, { device })`), so an upstream signature change lands there.
4. `cd packages/ai-decision && bunx tsc -p tsconfig.vendor.json` — the vendor tsconfig is
   `strict: true` only (upstream's own settings), so a refresh that needs a looser or tighter
   setting shows up as a build error rather than a silent repo-wide relaxation.

The build compiles the vendored tree with its own `tsconfig.vendor.json` into
`dist/vendor/laya-ts/`; the package `tsconfig.json` / `tsconfig.build.json` and `biome.json` exclude
`src/vendor/**` so nothing else in the package inherits upstream's coding style or platform access.
