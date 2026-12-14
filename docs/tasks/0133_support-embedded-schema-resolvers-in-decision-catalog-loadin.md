---
schema_version: 1
name: Support embedded schema resolvers in decision catalog loading
status: done
template: issue
created_at: 2026-12-09T17:26:12.339Z
updated_at: "2026-12-14T21:42:02.409Z"

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
feature_id: N2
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
| R1 | MET | Public file loading forwards the options to the parser, which passes the resolver through to structured-config validation and then applies Zod and cross-field validation. `packages/ai-decision/src/catalog.ts:50-101` and `packages/ai-decision/tests/catalog.test.ts:100-136`. |
| R2 | MET | Embedded resolution succeeds, while invalid schema input, invalid fallback semantics, and resolver failure each reject. `packages/ai-decision/tests/catalog.test.ts:100-136`. |
| R3 | MET | The README documents the additive resolver and validation contract. `packages/ai-decision/README.md:8-11`. Final repository gate and all-package build passed. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Embedded catalog resolves through the caller context | MET | test | The embedded manifest and schema fixture resolves and parses through the public parser. `packages/ai-decision/tests/catalog.test.ts:100-121`. |
| AC2 — Invalid schema and decision semantics reject | MET | test | Invalid schema version, unresolved fallback and thrown resolver all reject. `packages/ai-decision/tests/catalog.test.ts:122-136`. |
| AC3 — Additive API is documented and gates pass | MET | command | `packages/ai-decision/README.md:8-11`; `bun run spur-check` and `bun run build` passed. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Inline review — PASS.** Functional traceability covers R1–R3 and AC1–AC3 with failure-first regression evidence. SECUA: validation and native uncertainty preserved; no secret-bearing abort reason persisted; no new dependency, public command, provisioning or hosted escalation. Architecture: repair the owning facade and reuse existing runtime/schema/cancellation seams. No open P1/P2 findings. Broader timing failures under concurrent work are retained in prior logs; the final unchanged gate passed with those competing runs finished. Source/dist builds match the reproducible Spur patches. No commit, tag or publication performed.

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-12-09T17:37:14.440Z todo → wip (system)
- 2026-12-09T18:00:59.571Z wip → testing (system)
- 2026-12-09T18:01:00.010Z testing → done (system)

