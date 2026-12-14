---
schema_version: 1
name: Honor turn session deadlines and abort signals
status: done
template: issue
created_at: 2026-12-09T17:34:50.454Z
updated_at: "2026-12-14T21:42:04.231Z"

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
feature_id: A4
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
| R1 | MET | Deadline and live abort request the existing native cancellation path with bounded grace. `packages/ai-runner/src/turn-session.ts:517-550` and `packages/ai-runner/tests/turn-session.test.ts:275-298`. |
| R2 | MET | Pre-aborted turns settle before writing and terminal cleanup clears the timer and listener. `packages/ai-runner/src/turn-session.ts:492-529` and `packages/ai-runner/tests/turn-session.test.ts:300-350`. |
| R3 | MET | Tests preserve terminal identity and prove a subsequent turn works. `packages/ai-runner/tests/turn-session.test.ts:275-320`. The historical failure-first receipt `.spur/run/P2-runner-red.log:109-123` records failures for pre-abort and cleanup before implementation. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Deadline and abort use native cancellation | MET | test | Deadline and signal cases each assert interruption and native terminal identity. Missing native evidence still produces outcome-unknown at grace expiry. `packages/ai-runner/tests/turn-session.test.ts:261-298`. |
| AC2 — Pre-abort and terminal cleanup preserve session safety | MET | test | No prompt write on pre-abort, no stale cancellation after settlement, listener removed, invalid numeric budgets reject. `packages/ai-runner/tests/turn-session.test.ts:300-363`. |
| AC3 — Native attribution and session reuse survive regression proofs | MET | test | Native turn identity survives cancellation and the pre-aborted session runs a fresh turn successfully. `packages/ai-runner/tests/turn-session.test.ts:275-320`. |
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

