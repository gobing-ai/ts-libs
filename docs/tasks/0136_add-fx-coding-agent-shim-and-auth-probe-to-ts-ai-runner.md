---
schema_version: 1
name: Add fx coding agent shim and auth probe to ts-ai-runner
status: done
template: feature-impl
created_at: 2026-12-14T21:34:30.296Z
updated_at: "2026-12-14T21:54:58.476Z"
feature_id: A6
priority: P1
tags:
  - ai-runner
  - fx

done_forced: "true"
done_reason: "Verified inline: bun run spur-check (3300 pass, 0 fail, 54 pre-check + 7 post-check rules, 60/60 rule-fixtures), bun run build (10/10 packages), and live fx 0.0.20 AgentDetector/DoctorRunner E2E probe passed."
---

## 0136. Add fx coding agent shim and auth probe to ts-ai-runner

### Background

`fx` (`0.0.20` at `/Users/robin/.local/bin/fx`, documented at `https://fx.sh/docs/using-fx/cli`) is a native terminal coding agent with non-interactive `fx ask`, `fx status --json`, and session resume (`--resume <last|id>`). Adding a tier-1 `AgentShim` and auth probe in `packages/ai-runner/` lets `AgentDetector`, `DoctorRunner`, `AiRunner`, and downstream `spur agent` drivers discover, health-check, and invoke `fx`. Covers all scenarios R1–R5.

### Requirements

- Add `'fx'` to `AgentName` in `packages/ai-runner/src/agents/shims.ts`.
- Implement `fxShim` (`command: 'fx'`, `tier: 1`): `--help`, `--version`, `ask --auto` (with `--json` when `mode === 'json'`, `--model <model>`, `--resume <sessionId>` when `sessionId` is set else `--resume last` when `continue === true` and neither `sessionId` nor `sessionDir` is set, and `-- <input>`), and `status --json` for auth.
- Register `'fx'` in `AGENT_SHIMS`, `AGENT_SESSION_CAPABILITY` (`verifiedAgainst: '0.0.20'`, `supportsResumeById: true`, `supportsStructuredOutput: true`, `supportsSessionDir: false`, `supportsPersistentStdin: false`), `TIER1_PRIORITY`, and `DISPLAY_ORDER` (keeping `'fm'` last).
- Add `fx` auth detection in `packages/ai-runner/src/agents/auth-shims.ts` parsing `fx status --json`.
- Update `packages/ai-runner/README.md`, `packages/ai-decision/tests/output/agent-e2e-transcript.json`, and add unit tests in `packages/ai-runner/tests/agents/`.

### Acceptance Criteria

- [ ] AC1 — Canonical fx agent registration
- [ ] AC2 — fx help, version, and ask prompt command construction
- [ ] AC3 — fx session capability metadata
- [ ] AC4 — fx authentication detection via status JSON probe
- [ ] AC5 — Documentation, golden transcript, and test suite verification

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: add `fxShim` directly to `packages/ai-runner/src/agents/shims.ts` and `checkFxAuth` to `packages/ai-runner/src/agents/auth-shims.ts`, matching the existing `gemini-api`/`hermes`/`deepseek` shim pattern. Rejected alternative: implementing a `TurnSessionDriver` over `fx acp` (out of scope for this shim). Key invariants: `'fm'` remains the final element of `DISPLAY_ORDER` and the only `textOnly: true` shim.

### Plan

- Update `packages/ai-runner/src/agents/shims.ts` with `AgentName`, `fxShim`, `AGENT_SHIMS`, `AGENT_SESSION_CAPABILITY`, `TIER1_PRIORITY`, and `DISPLAY_ORDER`.
- Update `packages/ai-runner/src/agents/auth-shims.ts` with `checkFxAuth`.
- Add tests in `packages/ai-runner/tests/agents/shims.test.ts` and `packages/ai-runner/tests/agents/auth-shims.test.ts`.
- Update `packages/ai-decision/tests/output/agent-e2e-transcript.json` and `packages/ai-runner/README.md`.
- Run `bun run spur-check` and `bun run build` to verify.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-14T21:35:05.189Z todo → wip (system)
- 2026-12-14T21:41:00.149Z wip → testing (system)
- 2026-12-14T21:41:01.165Z testing → done (system)
- 2026-12-14T21:54:58.476Z feature_id P → A6 (system)

