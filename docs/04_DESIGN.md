---
name: Design
doc: 04_DESIGN
owns: SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO; index over docs/design/
authority: derived
version: 1.9.0
derived_from: [00_ADR, 01_PRD]
owner: Robin Min
updated_at: 2026-12-15
read_before: changing a public export, config key, schema, or DTO
edit_rules: 99 §6.5
sync: [T3, T9]
---

# Design

This workspace has no product CLI or UI surface. Package source and export maps define the concrete
API; generated declarations are the compile-time contract.

## Surface index

| Surface | Status | Design document |
|---------|--------|-----------------|
| Package entry points and subpaths | current | [`package-exports.md`](design/package-exports.md) |
| Original `DecisionMaker` design | historical ADR-026; ownership and signatures superseded by ADR-043 (see `ai-decision-consolidation.md`) | [`decision-maker.md`](design/decision-maker.md) |
| Laya local decision backend (`ts-laya-mlx`) | superseded 2026-12-02 — ADR-044 (see `ai-decision-consolidation.md`) | [`laya-local-decision-backend.md`](design/laya-local-decision-backend.md) |
| Apple `fm` decision backend (`ts-decision-fm`) and `fm` agent | superseded 2026-12-02 — ADR-043; the `fm` agent shim itself is live in `ts-ai-runner` | [`decision-fm-backend.md`](design/decision-fm-backend.md) |
| Browser profile sessions (`ts-browser-automation`) | built 2026-09-26 — ADR-032 | [`browser-profile-sessions.md`](design/browser-profile-sessions.md) |
| AI decision catalog and hub (`ts-ai-decision`) | built 2026-10-03, extended 2026-12-02 and 2026-12-03 — `packages/ai-decision`; contract, eight providers, registry (`configured()`, `builtins.only`), catalog loader, `DecisionHub`, vendored laya-ts (ADR-033/040/043/044/045) | [`ai-decision-catalog.md`](design/ai-decision-catalog.md) |
| Hosted Clef decision backend (`ts-decision-clef`) | superseded 2026-12-02 — ADR-043; the provider lives in `ts-ai-decision` | [`decision-clef-backend.md`](design/decision-clef-backend.md) |
| LLM agent decision backend + sampled-driver core | built 2026-10-19, relocated 2026-12-02 — ADR-038/ADR-043 | [`llm-agent-decision-backend.md`](design/llm-agent-decision-backend.md) |
| Hosted Gemini Decision 1 & GPT-6 Luna decision backends | built 2026-11-17, superseded 2026-12-02 — ADR-042/ADR-043 | [`gemini-and-openai-decision-backends.md`](design/gemini-and-openai-decision-backends.md) |
| Decision contract + embedded `DecisionProvider`s consolidated into `ts-ai-decision` | built 2026-12-02 — ADR-043/ADR-044/ADR-045, feature O4 | [`ai-decision-consolidation.md`](design/ai-decision-consolidation.md) |
| Opt-in managed local Kev server for `kev-local` | built 2026-12-02, extended 2026-12-03 — ADR-046 + amendment, feature O5 (`startKevServer` + `providerOptions['kev-local'].autoStart`, `onSpawn`) | [`kev-server-lifecycle.md`](design/kev-server-lifecycle.md) |

Cross-package and platform constraints are architectural decisions in `docs/00_ADR.md`, not
duplicated here.
