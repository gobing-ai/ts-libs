---
name: Features
doc: 05_FEATURES
owns: STATUS — feature decomposition + state; index over docs/features/
authority: derived
version: 1.7.0
derived_from: [00_ADR, 01_PRD]
owner: Robin Min
updated_at: 2026-12-15
read_before: finding a feature's state
edit_rules: 99 §6.6
sync: [T4, T9]
---

# Features

Feature satellites are owned by `spur feature`. Refresh the [generated roster](features/INDEX.md)
with `spur feature refresh --feature <id>` after satellite changes.

## Feature summary

| ID | Feature | Status | Satellite |
|----|---------|--------|-----------|
| A | ts-ai-runner | 🔶 partial | [`A_ts-ai-runner.md`](features/A_ts-ai-runner.md) |
| A1 | ↳ Add Grok coding agent to ts-ai-runner | ✅ done | [`A1_add-grok-coding-agent-to-ts-ai-runner.md`](features/A1_add-grok-coding-agent-to-ts-ai-runner.md) |
| A2 | ↳ Provider-neutral DecisionMaker over TypeSafe Jev | ✅ done | [`A2_provider-neutral-decisionmaker-over-typesafe-jev-in-ts-ai-runner.md`](features/A2_provider-neutral-decisionmaker-over-typesafe-jev-in-ts-ai-runner.md) |
| A3 | ↳ Hosted Clef decision backend (ADR-037) | ✅ done | [`A3_cloudflare-clef-decision-backend-in-ts-decision-clef.md`](features/A3_cloudflare-clef-decision-backend-in-ts-decision-clef.md) |
| A4 | ↳ Turn session deadlines and abort signals | ✅ done | [`A4_turn-session-deadlines-and-abort-signals.md`](features/A4_turn-session-deadlines-and-abort-signals.md) |
| A5 | ↳ gemini-api coding agent shim in ts-ai-runner | ✅ done | [`A5_gemini-api-coding-agent-shim-in-ts-ai-runner.md`](features/A5_gemini-api-coding-agent-shim-in-ts-ai-runner.md) |
| A6 | ↳ fx coding agent shim in ts-ai-runner | ✅ done | [`A6_fx-coding-agent-shim-in-ts-ai-runner.md`](features/A6_fx-coding-agent-shim-in-ts-ai-runner.md) |
| B | ts-db | 🔶 partial | [`B_ts-db.md`](features/B_ts-db.md) |
| C | ts-dual-workflow-engine | ⏳ planned | [`C_ts-dual-workflow-engine.md`](features/C_ts-dual-workflow-engine.md) |
| C1 | ↳ Workflow YAML rule-style extensions | ✅ done | [`C1_workflow-yaml-rule-style-extensions.md`](features/C1_workflow-yaml-rule-style-extensions.md) |
| C2 | ↳ Durable structured fork-join parallel execution | ✅ done | [`C2_durable-structured-fork-join-parallel-execution.md`](features/C2_durable-structured-fork-join-parallel-execution.md) |
| C3 | ↳ Static dependency DAG workflow execution mode | ✅ done | [`C3_static-dependency-dag-workflow-execution-mode.md`](features/C3_static-dependency-dag-workflow-execution-mode.md) |
| D | ts-infra | 🔶 partial | [`D_ts-infra.md`](features/D_ts-infra.md) |
| D1 | ↳ Restore System Events observability coverage | ✅ done | [`D1_restore-system-events-observability-coverage.md`](features/D1_restore-system-events-observability-coverage.md) |
| E | ts-llm-jsonl-importer | 🔶 partial | [`E_ts-llm-jsonl-importer.md`](features/E_ts-llm-jsonl-importer.md) |
| F | ts-rule-engine | ⏳ planned | [`F_ts-rule-engine.md`](features/F_ts-rule-engine.md) |
| F1 | ↳ Rule fixture verification | ✅ done | [`F1_rule-fixture-verification.md`](features/F1_rule-fixture-verification.md) |
| G | ts-runtime | ⏳ planned | [`G_ts-runtime.md`](features/G_ts-runtime.md) |
| H | ts-utils | ⏳ planned | [`H_ts-utils.md`](features/H_ts-utils.md) |
| I | Add DeepSeek dsh coding agent support | 🔶 partial | [`I_add-deepseek-dsh-coding-agent-support.md`](features/I_add-deepseek-dsh-coding-agent-support.md) |
| I1 | ↳ Upgrade the dsh shim to the 0.2.x headless contract | ✅ done | [`I1_upgrade-the-dsh-shim-to-the-0-2-x-headless-contract.md`](features/I1_upgrade-the-dsh-shim-to-the-0-2-x-headless-contract.md) |
| J | Local Laya decision backend in ts-laya-mlx | ✅ done | [`J_local-laya-decision-backend-in-ts-laya-mlx.md`](features/J_local-laya-decision-backend-in-ts-laya-mlx.md) |
| K | Apple fm on-device agent and ts-decision-fm decision backend | ✅ done | [`K_apple-fm-on-device-agent-and-ts-decision-fm-decision-backend.md`](features/K_apple-fm-on-device-agent-and-ts-decision-fm-decision-backend.md) |
| L | hardening-review-remediation | ✅ done | [`L_hardening-review-remediation.md`](features/L_hardening-review-remediation.md) |
| L1 | ↳ Preserve emitted JavaScript text during ESM import repair | ✅ done | [`L1_preserve-emitted-javascript-text-during-esm-import-repair.md`](features/L1_preserve-emitted-javascript-text-during-esm-import-repair.md) |
| M | Reusable browser profile automation | ✅ done | [`M_reusable-browser-profile-automation.md`](features/M_reusable-browser-profile-automation.md) |
| N | Declarative AI decision catalog and hub in ts-ai-decision | 🔶 partial | [`N_declarative-ai-decision-catalog-and-hub-in-ts-ai-decision.md`](features/N_declarative-ai-decision-catalog-and-hub-in-ts-ai-decision.md) |
| N1 | ↳ Decision hub answer validation | ✅ done | [`N1_decision-hub-answer-validation.md`](features/N1_decision-hub-answer-validation.md) |
| N2 | ↳ Embedded schema resolvers in decision catalog loading | ✅ done | [`N2_embedded-schema-resolvers-in-decision-catalog-loading.md`](features/N2_embedded-schema-resolvers-in-decision-catalog-loading.md) |
| O | Decision models and decision makers | 🔶 partial | [`O_decision-models-and-decision-makers.md`](features/O_decision-models-and-decision-makers.md) |
| O1 | ↳ LLM agents as decision makers and decision-backend boundary cleanup | ✅ done | [`O1_llm-agents-as-decision-makers-and-decision-backend-boundary-cleanup.md`](features/O1_llm-agents-as-decision-makers-and-decision-backend-boundary-cleanup.md) |
| O2 | ↳ Decision maker fallback chains, shadow makers and fallback diagnostics | ✅ done | [`O2_decision-maker-fallback-chains-shadow-makers-and-fallback-diagnostics.md`](features/O2_decision-maker-fallback-chains-shadow-makers-and-fallback-diagnostics.md) |
| O3 | ↳ Gemini Decision 1 and GPT-6 Luna DecisionMaker drivers (ADR-042) | ✅ done | [`O3_gemini-decision-1-and-gpt-6-luna-decisionmaker-drivers.md`](features/O3_gemini-decision-1-and-gpt-6-luna-decisionmaker-drivers.md) |
| O4 | ↳ Consolidate the decision contract and providers into ts-ai-decision | ✅ done | [`O4_consolidate-decision-contract-and-providers-into-ts-ai-decision.md`](features/O4_consolidate-decision-contract-and-providers-into-ts-ai-decision.md) |
| O5 | ↳ Managed local Kev server lifecycle for kev-local | ✅ done | [`O5_managed-local-kev-server-lifecycle-for-kev-local.md`](features/O5_managed-local-kev-server-lifecycle-for-kev-local.md) |
| O6 | ↳ npm deprecation of retired decision packages after 0.9.0 | ✅ done | [`O6_npm-deprecation-of-retired-decision-packages-after-0-9-0.md`](features/O6_npm-deprecation-of-retired-decision-packages-after-0-9-0.md) |
| O7 | ↳ Self-loading laya-local provider from an exported ONNX model directory | ✅ done | [`O7_self-loading-laya-local-provider-from-an-exported-onnx-model-directory.md`](features/O7_self-loading-laya-local-provider-from-an-exported-onnx-model-directory.md) |
| O8 | ↳ Side-effect-free maker readiness and supervisable kev-local spawn | ✅ done | [`O8_side-effect-free-maker-readiness-and-supervisable-kev-local-spawn.md`](features/O8_side-effect-free-maker-readiness-and-supervisable-kev-local-spawn.md) |

**Status legend:** ✅ done · 🔶 partial · ⏳ planned · 💤 deferred
