---
schema_version: 1
name: Retire the five per-backend decision packages and record the 0.9.0 migration
status: todo
template: feature-impl
created_at: 2026-12-02T19:56:58.317Z
updated_at: "2026-12-02T20:33:38.515Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - release
  - docs
  - breaking

dependencies: ["0126"]
estimate_hours: 4
---

## 0127. Retire the five per-backend decision packages and record the 0.9.0 migration

### Background

Close-out. It verifies that the five per-backend packages are gone (deleted in 0123–0125), flips the planned docs to built, marks the superseded ADR parts and writes the 0.9.0 BREAKING migration. npm deprecation is follow-up O6, an operator release action; nothing is published here.

Implements: R11 (the five per-backend packages are retired from the workspace); R12 (ADRs and docs record the consolidation with migration notes).

Design: docs/design/ai-decision-consolidation.md (ADR-043/044/045).

Rubric: E3 D1 L2 C1 R2 = 9 → decompose (distinct docs review gate; R=high for the published migration surface).

**Refine corrections (2026-12-02)**

1. **Deletions moved earlier.** Each retired package now leaves in the task that embeds it:
   - decision-fm in 0123 (needed to break the ai-decision ↔ decision-fm cycle);
   - clef/gemini/openai in 0124;
   - laya-mlx in 0125.

   Old R1 reduces to a zero-reference verification sweep. The task title still says "Retire the five per-backend decision packages"; the CLI cannot rename it, so it is recorded here. The estimate is re-set from the batch default to 4h.
2. **Package count.** The workspace goes from **15 → 10** packages, not 14 → 9 (verified against `ls packages/`).
3. **Stale package table.** The AGENTS.md (CLAUDE.md symlink) package table lists the five retired packages and has no `ts-ai-decision` row (`grep ts-ai-decision AGENTS.md` → none). Root `README.md` also names the retired packages. Both are in scope.
4. **Satellite inventory.** These design satellites reference the retired packages: `decision-fm-backend.md`, `laya-local-decision-backend.md`, `decision-clef-backend.md`, `gemini-and-openai-decision-backends.md`, `llm-agent-decision-backend.md`, `ai-decision-catalog.md`, `package-exports.md`.
   - The first four get a `status: superseded` front-matter line plus a one-line pointer to `ai-decision-consolidation.md`. Their bodies are not rewritten (history).
   - The last three are updated in place, because they describe live surfaces.
5. **Generated docs.** `docs/05_FEATURES.md` is generated from the `spur feature`-owned satellites, so it is never hand-edited (CLAUDE.md key files). Regenerate it with `spur feature refresh`. `docs/02_ROADMAP.md` is derived; it changes only if the constitution's sync triggers require it.
6. **0.8.x stays on npm (verified).** `npm view @gobing-ai/ts-{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai} version` → `0.8.9` for all five on 2026-12-02. Pinned consumers keep working until O6 deprecates them.
7. **CHANGELOG breaking items.** The migration table must also carry the breaking items discovered during refine:
   - `createDecisionMaker()` with no provider now throws (0123);
   - the fm alias names `buildFmSchema`/`FM_INSTRUCTIONS`/`FmSchema` are dropped (0123);
   - provider names `gemini-decision` → `gemini` and `openai-luna` → `openai` (0124);
   - laya-local takes no `model` (0125);
   - `makerOptions`/`driverOptions` → `providerOptions` + `env` (0126);
   - `DecisionConnectionError` is now classified `no-backend` (0126);
   - the clef-omni id is `@cf/cloudflare/clef-omni` (0124).
8. **Leftover rules and fixtures.** Most rule edits happened in 0123–0125. This task asserts that none remain: `rg -n "decision-fm|laya-mlx|decision-clef|decision-gemini|decision-openai|johnhenry/laya" --glob '!CHANGELOG.md' --glob '!docs/00_ADR.md' --glob '!docs/design/*' --glob '!docs/tasks/*' --glob '!docs/features/*' --glob '!.wolf/*' --glob '!.spur/run/*'` returns nothing.

### Requirements

- [ ] R1. Verify the removal. `packages/` holds exactly 10 packages, and none of `decision-fm`, `laya-mlx`, `decision-clef`, `decision-gemini`, `decision-openai` exists. The correction-8 `rg` sweep returns no match. `bun.lock` has no entry for them or for `@johnhenry/laya`.
- [ ] R2. Update AGENTS.md (= CLAUDE.md):
  - remove the five retired rows;
  - add a `ts-ai-decision` row: "decision contract (DecisionMaker/DecisionProvider), embedded providers (typesafe, kev-local, llm-agent, fm-local, laya-local, clef, gemini, openai), registry and hub";
  - drop the decision mention from the `ts-ai-runner` row.

  Update root `README.md` the same way.
- [ ] R3. In `docs/00_ADR.md`, ADR-043/044/045 status → `Accepted (built)`. Add one dated `Superseded in part by ADR-043 (2026-12-02): <what>` line under each of ADR-027/028/029/037/039/041/042, per constitution §6.1. The old ADR bodies are not rewritten.
- [ ] R4. Update the docs:
  - `docs/03_ARCHITECTURE.md`: replace the "(accepted design … not yet built)" consolidation section with the built description, and remove the per-package decision sections for the retired packages;
  - `docs/04_DESIGN.md`: index row → built, and old satellites marked superseded;
  - `ai-decision-consolidation.md`: `status: built`;
  - the four superseded satellites: `status: superseded` + pointer;
  - `llm-agent-decision-backend.md`, `ai-decision-catalog.md` and `package-exports.md`: updated in place;
  - run `spur feature refresh` for `05_FEATURES.md`.
- [ ] R5. `packages/ai-decision/README.md` documents:
  - the contract exports;
  - each of the 8 built-ins, with options and the env fallback table;
  - kev-local setup (`uv run python -m kev.serve`, default URL/model, chain `['kev-local','llm-agent']`);
  - laya-local setup (`createLayaProvider({ agent: await Agent.load(dir) })`, laya-ts not on npm, ONNX export step).

  `packages/ai-runner/README.md` drops the decision content and points to ts-ai-decision.
- [ ] R6. Open a `CHANGELOG.md` 0.9.0 section with a `BREAKING CHANGE` migration table: every old import → new import (design satellite § Migration) plus the correction-7 items, and the upstream versions table checked on 2026-12-02. Version manifests are not touched; `bump-ver` is operator-run.
- [ ] R7. `bun run spur-check` and `bun run build` pass, and `git status` shows only intentional changes.

### Acceptance Criteria

- [ ] AC1 — The five per-backend packages are retired from the workspace
- [ ] AC2 — ADRs and docs record the consolidation with migration notes

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-02T20:33:38.159Z

- **Q: Delete the packages here?** No. Each one is deleted where it is embedded (0123/0124/0125), and this task verifies the removal. (Refine 2026-12-02, --auto.)
- **Q: Rewrite or supersede the old decision satellites?** Supersede them: front matter plus a pointer, keeping history. The live-surface satellites are updated in place. (Refine 2026-12-02, --auto.)

### Design

**Chosen.** A docs and verification close-out after per-task hard removal. 0.8.9 stays on npm for anyone pinned (verified 2026-12-02), and npm deprecation follows in O6.

**Rejected.** Thin re-export shells, which would double the release surface the consolidation exists to remove (Robin, 2026-12-02).

**Invariants.**
- Never edit `.github/workflows/`.
- Never hand-edit internal version ranges.
- No `bump-ver`, no `bun run release`, no publish, no `npm deprecate`.
- Old ADR bodies are not rewritten; only status and supersede lines change.
- `05_FEATURES.md` changes only through `spur feature refresh`.
- Edit numbered docs only per `docs/99_PROJECT_CONSTITUTION.md` (read §6 before editing).

**Supersede map** (exact lines for R3):

| ADR | Superseded part | By |
|---|---|---|
| ADR-027 | laya-mlx process bridge | ADR-044 |
| ADR-028 | fm resolved dynamically from ai-runner | ADR-043 |
| ADR-029 | ts-decision-fm package | ADR-043 |
| ADR-037 | ts-decision-clef package boundary | ADR-043 |
| ADR-039 | typesafe bridge in ai-runner | ADR-043 |
| ADR-041 | laya-mlx optional dependency + os gate | ADR-044 |
| ADR-042 | ts-decision-gemini/openai package boundaries | ADR-043 |

Verify each row against the ADR text before writing, and narrow a row if the ADR says more.

**Anti-patterns.**
- No CHANGELOG claim without a citation; the `changelog-claim-citation` rule applies (`scripts/verify-rule-fixtures.ts:55`).
- Do not copy the design satellite wholesale into the README; link it.

**Handoff.** O6 (npm deprecation) and O5 (Kev server lifecycle) stay backlog features.

### Plan

1. **Removal sweep.** Run the correction-8 `rg` sweep plus `ls packages | wc -l` (expect 10); fix any straggler. Test intent: the sweep output is empty, which is recorded as evidence.
2. **Package tables.** Update the AGENTS.md and root README package tables.
3. **ADRs.** Read constitution §6, then write the ADR status and supersede lines from the Design map.
4. **Docs.** Update 03/04, the satellites' front matter and the three live satellites; run `spur feature refresh`.
5. **READMEs.** Update the ai-decision and ai-runner READMEs.
6. **CHANGELOG.** Write the 0.9.0 BREAKING section: the migration table, the correction-7 items and the versions table, with citations.
7. **Gate.** `bun run spur-check` + `bun run build` + `git status`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
