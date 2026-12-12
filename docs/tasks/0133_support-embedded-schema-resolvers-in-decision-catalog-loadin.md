---
schema_version: 1
name: Support embedded schema resolvers in decision catalog loading
status: done
template: issue
created_at: 2026-12-09T17:26:12.339Z
updated_at: "2026-12-09T18:01:00.033Z"

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0133. Support embedded schema resolvers in decision catalog loading

### Background

Spur compiled catalogs reference package schemas unavailable through node_modules in Bun standalone binaries. The SDK must expose the runtime resolver without suppressing validation.

### Requirements

- [x] R1. Forward the existing structured-config resolver into decision catalog schema validation without disabling JSON-schema or semantic checks.
- [x] R2. Cover embedded valid catalogs and invalid schema/semantic input with deterministic tests.
- [x] R3. Document the additive option and pass package and repository gates.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Embedded catalog resolves through the caller context (req: R1)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions

Scenario: AC2 — Invalid schema and decision semantics reject (req: R2)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions

Scenario: AC3 — Additive API is documented and gates pass (req: R3)
Given the existing public SDK facade
When the corresponding regression and required gates run
Then the requirement is met without disabling validation or weakening assertions
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

Add CatalogLoadOptions.resolve using StructuredConfigLoadOptions.resolve and forward it alongside the existing fileSystem seam. Keep JSON-schema, Zod and cross-field checks enabled.

### Plan

Write failure-first resolver cases; expose and forward the runtime resolver; document and verify package plus repository gates.

### Root Cause

packages/ai-decision/src/catalog.ts forwarded validateSchema and fileSystem, but omitted the runtime resolver callback.

### Solution

packages/ai-decision/src/catalog.ts exposes and forwards resolve; tests/catalog.test.ts adds failure-first embedded resolver, schema/semantic failure and resolver-error proofs; README documents the manifest-resolution contract. Spur consumes the source/dist/type repair through a reproducible tracked Bun patch; no release is published.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/ai-decision/src/catalog.ts:30 and :75 expose and forward the optional ts-runtime resolver alongside fileSystem; schema, Zod and cross-field validation remain enabled. |
| R2 | MET | packages/ai-decision/tests/catalog.test.ts:105 exercises embedded success, JSON-schema refusal, semantic refusal and resolver errors. RED P2-schema-red.log then GREEN P2-schema-green.log; included in the final full gate. |
| R3 | MET | packages/ai-decision/README.md:8 documents the manifest resolver. All-package build P2-sdk-final-build.log PASS; unchanged spur-check P2-sdk-final-idle-gate.log PASS (3282 tests, zero failures, all54 pre/post rules and60/60 fixtures). Spur verifies source/bundle/compiled behavior and a fresh patched SDK install. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | packages/ai-decision/src/catalog.ts:30 and :75 expose and forward the optional ts-runtime resolver alongside fileSystem; schema, Zod and cross-field validation remain enabled. |
| AC2 | MET | test | packages/ai-decision/tests/catalog.test.ts:105 exercises embedded success, JSON-schema refusal, semantic refusal and resolver errors. RED P2-schema-red.log then GREEN P2-schema-green.log; included in the final full gate. |
| AC3 | MET | test | packages/ai-decision/README.md:8 documents the manifest resolver. All-package build P2-sdk-final-build.log PASS; unchanged spur-check P2-sdk-final-idle-gate.log PASS (3282 tests, zero failures, all54 pre/post rules and60/60 fixtures). Spur verifies source/bundle/compiled behavior and a fresh patched SDK install. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Inline review — PASS.** Functional traceability covers R1–R3 and AC1–AC3 with failure-first regression evidence. SECUA: validation and native uncertainty preserved; no secret-bearing abort reason persisted; no new dependency, public command, provisioning or hosted escalation. Architecture: repair the owning facade and reuse existing runtime/schema/cancellation seams. No open P1/P2 findings. Broader timing failures under concurrent work are retained in prior logs; the final unchanged gate passed with those competing runs finished. Source/dist builds match the reproducible Spur patches. No commit, tag or publication performed.

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-12-09T17:37:14.440Z todo → wip (system)
- 2026-12-09T18:00:59.571Z wip → testing (system)
- 2026-12-09T18:01:00.010Z testing → done (system)

