---
schema_version: 1
name: Add fx coding agent shim and auth probe to ts-ai-runner
status: done
template: feature-impl
created_at: 2026-12-14T21:34:30.296Z
updated_at: "2026-12-14T22:12:08.072Z"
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

- [x] AC1 — Canonical fx agent registration
- [x] AC2 — fx help, version, and ask prompt command construction
- [x] AC3 — fx session capability metadata
- [x] AC4 — fx authentication detection via status JSON probe
- [x] AC5 — Documentation, golden transcript, and test suite verification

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

- `packages/ai-runner/src/agents/shims.ts:266` registers the tier-1 Fx shim, builds help/version/status and one-shot prompt argv, and keeps explicit resume precedence and dash-leading prompts intact. `packages/ai-runner/src/agents/shims.ts:697` declares the session capabilities.
- `packages/ai-runner/src/agents/auth-shims.ts:167` classifies Fx status JSON, including refreshable auth. A probe that terminates without an exit code yields unknown.
- `packages/ai-runner/tests/agents/shims.test.ts:987` and `packages/ai-runner/tests/agents/auth-shims.test.ts:297` cover registry, command, capability, and probe behavior. `packages/ai-runner/README.md:518` and `packages/ai-decision/tests/output/agent-e2e-transcript.json:96` reflect the Fx registration.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | AgentName and AGENT_SHIMS register the canonical tier-1 Fx agent. The built SDK detects the installed binary. `packages/ai-runner/src/agents/shims.ts:19` and `packages/ai-runner/src/agents/shims.ts:584`. |
| R2 | MET | Help, version, status and ask argv use Fx flags. Tests cover JSON/text, model, explicit resume, bare continue, sessionDir suppression, and a literal dash-leading prompt. `packages/ai-runner/src/agents/shims.ts:266-289` and `packages/ai-runner/tests/agents/shims.test.ts:1000-1034`. https://fx.sh/docs/using-fx/cli |
| R3 | MET | Fx is registered in the capability table, tier priority and display order; fm remains last. `packages/ai-runner/src/agents/shims.ts:697-704`, `packages/ai-runner/src/agents/shims.ts:756-786`, and `packages/ai-runner/tests/agents/shims.test.ts:1036-1046`. |
| R4 | MET | Fx status JSON distinguishes active or refreshable credentials, explicit negative auth, malformed output, and an interrupted probe. `packages/ai-runner/src/agents/auth-shims.ts:167-186` and `packages/ai-runner/tests/agents/auth-shims.test.ts:297-328`. |
| R5 | MET | README, golden transcript and focused tests cover the Fx registration and command contract. Current repository gate and build pass. `packages/ai-runner/README.md:357`, `packages/ai-runner/README.md:518`, and `packages/ai-decision/tests/output/agent-e2e-transcript.json:96`. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Canonical fx agent registration | MET | test | Resolves the canonical tier-1 shim in both lists with fm last. `packages/ai-runner/tests/agents/shims.test.ts:987-998`. |
| AC2 — fx help, version, and ask prompt command construction | MET | test | Covers help, version, JSON/text, model, resume and option terminator. Installed Fx help advertises the same flags. `packages/ai-runner/tests/agents/shims.test.ts:1000-1034` and `.spur/run/0136-verify-e2e.ts:10-20`. |
| AC3 — fx session capability metadata | MET | test | All five flags and note checked; installed version confirmed by the built SDK. `packages/ai-runner/tests/agents/shims.test.ts:1036-1046` and `.spur/run/0136-verify-e2e.log:1`. |
| AC4 — fx authentication detection via status JSON probe | MET | test | Active, refreshable, expired, absent, malformed and interrupted probe cases run. Real status JSON and DoctorRunner agree. `packages/ai-runner/tests/agents/auth-shims.test.ts:297-328` and `.spur/run/0136-verify-e2e.ts:22-34`. |
| AC5 — Documentation, golden transcript, and test suite verification | MET | command | README and the golden transcript were checked directly and the full gate replayed the snapshot. `packages/ai-runner/README.md:43`, `packages/ai-runner/README.md:357`, and `packages/ai-decision/tests/providers/llm-agent.test.ts:300-314`. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-14T21:35:05.189Z todo → wip (system)
- 2026-12-14T21:41:00.149Z wip → testing (system)
- 2026-12-14T21:41:01.165Z testing → done (system)
- 2026-12-14T21:54:58.476Z feature_id P → A6 (system)

