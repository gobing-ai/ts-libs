---
schema_version: 1
name: Add gemini-api coding agent shim and auth probe to ts-ai-runner
status: done
template: feature-impl
created_at: 2026-12-14T19:15:48.879Z
updated_at: "2026-12-14T21:42:05.927Z"
feature_id: A5
priority: P1
tags:
  - ai-runner
  - gemini-api

done_forced: "true"
done_reason: "Verified inline: bun run spur-check (3294 pass, 0 fail, 54 pre-check + 7 post-check rules, 60/60 rule-fixtures), bun run build (10/10 packages), and live gemini-api 0.5.0 AgentDetector/DoctorRunner E2E probe passed."
---

## 0135. Add gemini-api coding agent shim and auth probe to ts-ai-runner

### Background

Google's `gemini-api` CLI (`0.5.0` at `/Users/robin/.local/bin/gemini-api`, documented at `https://aistudio.google.com/docs/cli`) is a distinct tool from the deprecated `@google/gemini-cli` (`gemini`) and `antigravity-cli` (`agy`). Adding a tier-1 `AgentShim` and authentication probe in `packages/ai-runner/` lets `AgentDetector`, `DoctorRunner`, `AiRunner`, and downstream `spur agent` drivers discover, health-check, and invoke `gemini-api`. Covers all scenarios R1–R5.

### Requirements

- Add `'gemini-api'` to `AgentName` in `packages/ai-runner/src/agents/shims.ts` with alias `'gemini-api-cli'`.
- Implement `geminiApiShim` (`command: 'gemini-api'`, `tier: 1`): `--help`, `--version`, `agent run <input> --no-interactive` (supporting `--model`, `--previous-interaction-id`, `--stream=false --output-format json` for `json` mode, and `--output-format pretty` for `text` mode), and `whoami -o json` for auth.
- Register `'gemini-api'` in `AGENT_SHIMS`, `AGENT_SESSION_CAPABILITY` (`verifiedAgainst: '0.5.0'`, `supportsResumeById: true`, `supportsStructuredOutput: true`, `supportsSessionDir: false`, `supportsPersistentStdin: false`), `TIER1_PRIORITY`, and `DISPLAY_ORDER` (keeping `'fm'` last).
- Add `gemini-api` auth detection in `packages/ai-runner/src/agents/auth-shims.ts` checking `GEMINI_API_KEY` / `GEMINI_ACCESS_TOKEN` env vars and parsing `gemini-api whoami -o json` credential sources.
- Update `packages/ai-runner/README.md` and add unit tests in `packages/ai-runner/tests/`.

### Acceptance Criteria

- [x] AC1 — Canonical gemini-api agent registration and alias resolution
- [x] AC2 — gemini-api help, version, and prompt command construction
- [x] AC3 — gemini-api session capability metadata
- [x] AC4 — gemini-api authentication detection via env and whoami probe
- [x] AC5 — Documentation and test suite verification

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: add `geminiApiShim` directly to `packages/ai-runner/src/agents/shims.ts` and a dedicated `checkGeminiApiAuth` helper to `packages/ai-runner/src/agents/auth-shims.ts`, matching the existing `hermes`/`deepseek`/`grok` shim pattern. Rejected alternative: creating a `TurnSessionDriver` (not applicable because `gemini-api` has no persistent-stdin turn protocol). Key invariants: `'fm'` remains the final element of `DISPLAY_ORDER` and the only `textOnly: true` shim; existing `'gemini'` and `'antigravity-cli'` shims remain unchanged.

### Plan

- Update `packages/ai-runner/src/agents/shims.ts` with `AgentName`, `geminiApiShim`, `AGENT_SHIMS`, `AGENT_SESSION_CAPABILITY`, `TIER1_PRIORITY`, and `DISPLAY_ORDER`.
- Update `packages/ai-runner/src/agents/auth-shims.ts` with `checkGeminiApiAuth`.
- Add tests in `packages/ai-runner/tests/agents/shims.test.ts` and `packages/ai-runner/tests/agents/auth-shims.test.ts` (or `doctor-runner.test.ts` / `agent-detector.test.ts` as needed).
- Update `packages/ai-runner/README.md` with `gemini-api` entries.
- Run `bun run spur-check` and `bun run build` to verify.

### Solution

- `packages/ai-runner/src/agents/shims.ts:230` registers the tier-1 Gemini API CLI and its alias, declares capabilities, and builds help, version, auth, and prompt invocations. The positional prompt follows the option terminator so a leading dash stays part of the prompt.
- `packages/ai-runner/src/agents/auth-shims.ts:126` checks the two supported environment variables and falls back to the JSON auth probe. It distinguishes explicit credential absence from probe failures or unsupported source values.
- `packages/ai-runner/tests/agents/shims.test.ts:922` and `packages/ai-runner/tests/agents/auth-shims.test.ts:245` cover the shim and auth paths. `packages/ai-runner/README.md:43` documents the public agent name, and the capability and command tables document resume, output and authentication.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Canonical Gemini CLI and alias resolve and are independently registered. `packages/ai-runner/src/agents/shims.ts:231-236` and `packages/ai-runner/tests/agents/shims.test.ts:922-934`. |
| R2 | MET | The shim constructs help, version, auth, prompt, model, and resume invocations. The real CLI dry run checks a leading-dash prompt and the JSON request. `packages/ai-runner/tests/agents/shims.test.ts:936-972`. |
| R3 | MET | Capability metadata, tier priority, display order and final fm placement match the task. `packages/ai-runner/src/agents/shims.ts:689-696` and `packages/ai-runner/tests/agents/shims.test.ts:923-934` and `packages/ai-runner/tests/agents/shims.test.ts:975-985`. |
| R4 | MET | The env paths and whoami credential-source and exit classifications are exercised, including malformed output and indeterminate failures. `packages/ai-runner/tests/agents/auth-shims.test.ts:245-295`. https://aistudio.google.com/docs/cli#authentication |
| R5 | MET | README entries and focused cases were verified. `packages/ai-runner/README.md:43`, `packages/ai-runner/README.md:352`, `packages/ai-runner/README.md:509`, and `packages/ai-runner/tests/agents/shims.test.ts:922`. Final repository gate and all-package build passed. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Canonical gemini-api agent registration and alias resolution | MET | test | Canonical registration, alias, tier and display placement in `packages/ai-runner/tests/agents/shims.test.ts:922-934` plus real detector execution. |
| AC2 — gemini-api help, version, and prompt command construction | MET | command | Command shape in `packages/ai-runner/tests/agents/shims.test.ts:936-972`. `bun .spur/run/0135-verify-e2e.ts` passed: Gemini CLI built the expected output and resume request from a literal leading-dash prompt in dry-run JSON. |
| AC3 — gemini-api session capability metadata | MET | test | All five metadata fields inspected and tested. `packages/ai-runner/tests/agents/shims.test.ts:975-985`. |
| AC4 — gemini-api authentication detection via env and whoami probe | MET | test | Env, keyring, unset, auth exit, runtime failure and invalid JSON or source. `packages/ai-runner/tests/agents/auth-shims.test.ts:245-295`; live local whoami via DoctorRunner classified the installed CLI as authenticated. |
| AC5 — Documentation and test suite verification | MET | command | `packages/ai-runner/README.md:43`, `packages/ai-runner/README.md:352`, and `packages/ai-runner/README.md:509`; `bun run spur-check` and `bun run build` passed. |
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

- 2026-12-14T19:16:29.243Z todo → wip (system)
- 2026-12-14T19:25:52.232Z wip → testing (system)
- 2026-12-14T19:26:10.774Z testing → done (system)
- 2026-12-14T21:28:11.682Z feature_id P → A5 (system)

