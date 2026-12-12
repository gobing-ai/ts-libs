---
schema_version: 1
name: Honor turn session deadlines and abort signals
status: done
template: issue
created_at: 2026-12-09T17:34:50.454Z
updated_at: "2026-12-12T06:37:50.618Z"

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0134. Honor turn session deadlines and abort signals

### Background

Spur task 1558 retained a failing Codex deadline proof: TurnSession declares timeoutMs and signal but its implementation ignores both. P2 cannot ship while its full feature gate retains this failure.

### Requirements

- [x] R1. Honor existing timeoutMs and AbortSignal inputs through native cancellation with bounded grace.
- [x] R2. Remove timers and abort listeners when a turn settles; pre-aborted turns must not write a prompt.
- [x] R3. Preserve native terminal attribution and session reuse, with regression tests before implementation.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Deadline and abort use native cancellation (req: R1)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions

Scenario: AC2 — Pre-abort and terminal cleanup preserve session safety (req: R2)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions

Scenario: AC3 — Native attribution and session reuse survive regression proofs (req: R3)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

Use the existing TurnHandle.cancel path and bounded cancellation grace. Pre-aborted calls settle not-started before prompt writes; live deadlines and signals request native interruption; terminal settlement clears timers and listeners. Invalid numeric deadlines reject before mutation.

### Plan

Reproduce the Spur deadline regression; add deadline, signal, pre-abort and cleanup cases; implement in the shared turn-session facade; build and verify upstream and consuming Spur.

### Root Cause

packages/ai-runner/src/turn-session.ts startTurn implementation accepted only prompt/correlation despite the TurnSession interface already declaring timeoutMs and signal.

### Solution

packages/ai-runner/src/turn-session.ts consumes the interface input, requests bounded cancellation for deadline/abort, refuses pre-aborted prompt writes and cleans turn resources on settlement. tests/turn-session.test.ts covers deadlines, signals, pre-abort, reuse, cleanup and invalid numeric budgets before implementation. README records the behavior. Spur consumes source/dist/type parity through a tracked Bun patch; no release is published.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/ai-runner/src/turn-session.ts:471 consumes the declared timeoutMs/signal inputs through native cancel with unchanged bounded grace and native terminal identity. Failure-first tests P2-runner-red.log; final full gate PASS. Spur consumer P2-runner-consumer-green.log has nine passing native/replay scenarios and125 assertions, including the previously timed-out deadline. |
| R2 | MET | packages/ai-runner/tests/turn-session.test.ts covers pre-abort with no prompt, reusable session, terminal cleanup of deadline and abort listener, and invalid finite-budget refusal before mutation. All28 turn-session tests pass in the full gate. |
| R3 | MET | Existing cancel/native terminal attribution remains intact. README documents semantics. All-package build P2-sdk-final-build.log PASS; unchanged spur-check P2-sdk-final-idle-gate.log PASS (3282 tests, zero failures, all54 pre/post rules and60/60 fixtures). No timeout/threshold/assertion relaxation; no speculative stderr fix or isolation-mode change. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | packages/ai-runner/src/turn-session.ts:471 consumes the declared timeoutMs/signal inputs through native cancel with unchanged bounded grace and native terminal identity. Failure-first tests P2-runner-red.log; final full gate PASS. Spur consumer P2-runner-consumer-green.log has nine passing native/replay scenarios and125 assertions, including the previously timed-out deadline. |
| AC2 | MET | test | packages/ai-runner/tests/turn-session.test.ts covers pre-abort with no prompt, reusable session, terminal cleanup of deadline and abort listener, and invalid finite-budget refusal before mutation. All28 turn-session tests pass in the full gate. |
| AC3 | MET | test | Existing cancel/native terminal attribution remains intact. README documents semantics. All-package build P2-sdk-final-build.log PASS; unchanged spur-check P2-sdk-final-idle-gate.log PASS (3282 tests, zero failures, all54 pre/post rules and60/60 fixtures). No timeout/threshold/assertion relaxation; no speculative stderr fix or isolation-mode change. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Inline review — PASS.** Functional traceability covers R1–R3 and AC1–AC3 with failure-first regression evidence. SECUA: validation and native uncertainty preserved; no secret-bearing abort reason persisted; no new dependency, public command, provisioning or hosted escalation. Architecture: repair the owning facade and reuse existing runtime/schema/cancellation seams. No open P1/P2 findings. Broader timing failures under concurrent work are retained in prior logs; the final unchanged gate passed with those competing runs finished. Source/dist builds match the reproducible Spur patches. No commit, tag or publication performed.

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-12-09T17:37:17.868Z todo → wip (system)
- 2026-12-09T18:01:02.138Z wip → testing (system)
- 2026-12-09T18:01:02.585Z testing → done (system)

### Notes

2026-12-11 pre-release review follow-up: `timeoutMs` above 2_147_483_647 passed validation but overflowed `setTimeout` (Bun clamps to 1ms), cancelling the turn almost at once. `startTurn` now rejects it with `RangeError` (packages/ai-runner/src/turn-session.ts:478), matching runtime/src/process-group.ts MAX_TIMEOUT_MS; regression case 2_147_483_648 added to the invalid-deadline test (packages/ai-runner/tests/turn-session.test.ts:352). turn-session.test.ts: 29 pass / 0 fail.

