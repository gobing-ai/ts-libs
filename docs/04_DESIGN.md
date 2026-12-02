---
name: Design
doc: 04_DESIGN
owns: SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO; index over docs/design/
authority: derived
version: 1.8.0
derived_from: [00_ADR, 01_PRD]
owner: Robin Min
updated_at: 2026-10-21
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
| Package export maps | current | [`package-exports.md`](design/package-exports.md) |
| `DecisionMaker` (`ts-ai-runner`) | current | [`decision-maker.md`](design/decision-maker.md) |
| Laya local decision backend (`ts-laya-mlx`) | built 2026-09-21 — ADR-027/ADR-028; install gated to macOS (ADR-041) | [`laya-local-decision-backend.md`](design/laya-local-decision-backend.md) |
| Apple `fm` decision backend (`ts-decision-fm`) and `fm` agent | built 2026-09-23 — ADR-029/ADR-030/ADR-031 | [`decision-fm-backend.md`](design/decision-fm-backend.md) |
| Browser profile sessions (`ts-browser-automation`) | built 2026-09-26 — ADR-032 | [`browser-profile-sessions.md`](design/browser-profile-sessions.md) |
| AI decision catalog and hub (`ts-ai-decision`) | built 2026-10-03, extended 2026-10-19 — `packages/ai-decision`; catalog loader, `DecisionMakerRegistry`, `DecisionHub` (ADR-033, ADR-040, ADR-041) | [`ai-decision-catalog.md`](design/ai-decision-catalog.md) |
| Hosted Clef decision backend (`ts-decision-clef`) | built 2026-10-09 — ADR-037 | [`decision-clef-backend.md`](design/decision-clef-backend.md) |
| LLM agent decision backend + sampled-driver core; TypeSafe relocation | built 2026-10-19 — ADR-038/ADR-039, feature O1 | [`llm-agent-decision-backend.md`](design/llm-agent-decision-backend.md) |
| Hosted Gemini Decision 1 & GPT-6 Luna decision backends (`ts-decision-gemini`, `ts-decision-openai`) | built 2026-11-17 — ADR-042, feature O3 | [`gemini-and-openai-decision-backends.md`](design/gemini-and-openai-decision-backends.md) |
| Decision contract + embedded `DecisionProvider`s consolidated into `ts-ai-decision` | planned — ADR-043/ADR-044/ADR-045, feature O4 (not yet built) | [`ai-decision-consolidation.md`](design/ai-decision-consolidation.md) |
| Opt-in managed local Kev server for `kev-local` | planned — ADR-046, feature O5 (not yet built) | [`kev-server-lifecycle.md`](design/kev-server-lifecycle.md) |

Cross-package and platform constraints are architectural decisions in `docs/00_ADR.md`, not
duplicated here.
