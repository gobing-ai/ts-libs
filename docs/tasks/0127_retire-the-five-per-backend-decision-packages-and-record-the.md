---
schema_version: 1
name: Retire the five per-backend decision packages and record the 0.9.0 migration
status: done
template: feature-impl
created_at: 2026-12-02T19:56:58.317Z
updated_at: "2026-12-03T03:04:37.966Z"
feature_id: O4
priority: P1
tags:
  - ai-decision
  - release
  - docs
  - breaking

dependencies: ["0126"]
estimate_hours: 4
done_forced: "false"
done_reason: unforced close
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

- [x] R1. Verify the removal. `packages/` holds exactly 10 packages, and none of `decision-fm`, `laya-mlx`, `decision-clef`, `decision-gemini`, `decision-openai` exists. The correction-8 `rg` sweep returns no match. `bun.lock` has no entry for them or for `@johnhenry/laya`.
- [x] R2. Update AGENTS.md (= CLAUDE.md):
  - remove the five retired rows;
  - add a `ts-ai-decision` row: "decision contract (DecisionMaker/DecisionProvider), embedded providers (typesafe, kev-local, llm-agent, fm-local, laya-local, clef, gemini, openai), registry and hub";
  - drop the decision mention from the `ts-ai-runner` row.

  Update root `README.md` the same way.
- [x] R3. In `docs/00_ADR.md`, ADR-043/044/045 status → `Accepted (built)`. Add one dated `Superseded in part by ADR-043 (2026-12-02): <what>` line under each of ADR-027/028/029/037/039/041/042, per constitution §6.1. The old ADR bodies are not rewritten.
- [x] R4. Update the docs:
  - `docs/03_ARCHITECTURE.md`: replace the "(accepted design … not yet built)" consolidation section with the built description, and remove the per-package decision sections for the retired packages;
  - `docs/04_DESIGN.md`: index row → built, and old satellites marked superseded;
  - `ai-decision-consolidation.md`: `status: built`;
  - the four superseded satellites: `status: superseded` + pointer;
  - `llm-agent-decision-backend.md`, `ai-decision-catalog.md` and `package-exports.md`: updated in place;
  - run `spur feature refresh` for `05_FEATURES.md`.
- [x] R5. `packages/ai-decision/README.md` documents:
  - the contract exports;
  - each of the 8 built-ins, with options and the env fallback table;
  - kev-local setup (`uv run python -m kev.serve`, default URL/model, chain `['kev-local','llm-agent']`);
  - laya-local setup (`createLayaProvider({ agent: await Agent.load(dir) })`, laya-ts not on npm, ONNX export step).

  `packages/ai-runner/README.md` drops the decision content and points to ts-ai-decision.
- [x] R6. Open a `CHANGELOG.md` 0.9.0 section with a `BREAKING CHANGE` migration table: every old import → new import (design satellite § Migration) plus the correction-7 items, and the upstream versions table checked on 2026-12-02. Version manifests are not touched; `bump-ver` is operator-run.
- [x] R7. `bun run spur-check` and `bun run build` pass, and `git status` shows only intentional changes.

### Acceptance Criteria

- [x] AC1 — The five per-backend packages are retired from the workspace
- [x] AC2 — ADRs and docs record the consolidation with migration notes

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

Close-out: the retired packages are verified absent, the docs/ADRs record the consolidation as built,
and `CHANGELOG.md` carries the 0.9.0 breaking migration. Nothing is published; npm deprecation is O6.

| Area | Change |
| --- | --- |
| R1 verification | `packages/` holds exactly 10 packages (ai-decision, ai-runner, browser-automation, db, dual-workflow-engine, infra, llm-jsonl-importer, rule-engine, runtime, utils); none of the five retired ones exists, `bun.lock` names none of them or `@johnhenry/laya`, and the correction-8 sweep is clean apart from the historical references listed below. |
| `AGENTS.md` (R2) | Five retired rows removed; a `ts-ai-decision` row added ("decision contract (DecisionMaker/DecisionProvider), embedded providers …, registry and hub"); the `ts-ai-runner` row unchanged (it already described only the agent surface). |
| `README.md` (R2) | Mermaid graph reduced to the real 10-package shape (`ai-decision → runtime, ai-runner, infra`); the five per-package blurbs replaced by one `ts-ai-decision` blurb describing the whole decision plane; the test/package banner updated to 3,216 tests across 10 packages. |
| `docs/00_ADR.md` (R3) | ADR-043/044/045 status → `Accepted (built)`; a dated `Superseded in part by ADR-043/ADR-044 (2026-12-02)` line under ADR-027/028/029/037/039/041/042. Bodies untouched (append-only, 99 §6.1). |
| `docs/03_ARCHITECTURE.md` (R4) | Retired package sections (`decision-clef`, `laya-mlx`, `decision-fm`, `Decision backends`) removed; the "accepted design — not yet built" consolidation section replaced by `## Decision plane (built 2026-12-02 — ADR-043/ADR-044/ADR-045)` (contract, providers, registry, hub, and the five live invariants); the ai-decision section reduced to the catalog/hub layer with the dependency list corrected; the ai-runner section no longer claims `DecisionMaker`. |
| `docs/04_DESIGN.md` (R4) | Index rows flipped: the consolidation row is `built 2026-12-02`, the four retired satellites are `superseded 2026-12-02`, and the catalog/llm-agent rows describe the live surfaces. |
| Design satellites (R4) | `ai-decision-consolidation.md` → `status: built`; `decision-fm-backend.md`, `laya-local-decision-backend.md`, `decision-clef-backend.md`, `gemini-and-openai-decision-backends.md` → `status: superseded` + a one-line pointer banner, bodies kept as history; `llm-agent-decision-backend.md`, `ai-decision-catalog.md` and `package-exports.md` updated in place (paths, dependency tables, registry factory list, retired rows). |
| `docs/02_ROADMAP.md` | The Phase 3 row keeps its status and now names the provider's home after ADR-043; `docs/features/**` refreshed (`spur feature refresh --all`), with the unrelated row-order churn reverted to keep the diff surgical. |
| `packages/ai-decision/README.md` (R5) | Rewritten around the plane: contract/providers/registry/hub table, the eight built-ins with `providerOptions` and the env fallback table, `kev-local` setup (`uv run --extra serve python -m kev.serve`, defaults, `[kev-local, llm-agent]` chain), `laya-local` setup (`createLayaProvider({ agent: await Agent.load(dir) })`, laya-ts off npm, ONNX export), registry options (`providerOptions`/`env`), the provider extension point, and the TypeSafe provider section without the removed bridge. |
| `packages/ai-runner/README.md` (R5) | The decision chapters collapse to a pointer ("Decision Making — moved to `@gobing-ai/ts-ai-decision`") plus what this package still supplies (the coding-agent seam); the validators/sampler/custom-driver sections moved to pointers. |
| `CHANGELOG.md` (R6) | New `## [0.9.0] - 2026-12-02` section: a 14-row old→new migration table (imports, factory names, provider names, `makerOptions`/`driverOptions` → `providerOptions`/`env`, the `DecisionAuthError` → `DecisionConfigError` move, the `DecisionConnectionError` → `no-backend` reclassification, `createDecisionMaker()` now throwing, the dropped fm aliases, `laya-local` losing `model`, the `clef-omni` id) plus Added/Changed/Removed, each claim bullet carrying a `<!-- src: … -->` citation. Manifests untouched (`bump-ver` is operator-run). |
| `scripts/tests/release.test.ts` | The synthetic dependency-order fixture no longer names a retired package (`ts-laya-mlx` → `ts-leaf`), so the retirement sweep is clean without weakening the ordering assertion. |
| `packages/ai-decision/src/providers/fm/driver.ts:83` | The user-visible platform error now says `fm-local` (it still said `decision-fm`). |

**Historical references kept on purpose:** `docs/plans/*` (dated working documents, immutable by 99 §5),
the superseded satellites' bodies, the ADR bodies, `docs/05_FEATURES.md` rows linking historical feature
satellites, and `docs/04_DESIGN.md` rows describing what is superseded.

**Gate.** `bun run spur-check` clean (551 files, 14 workspace typechecks, all tests, both rule presets,
60/60 rule-fixture pairs incl. the changelog-claim-citation rule) and `bun run build` green for all 10
packages.

Verification fix pass (0123–0130 batch): corrected the consolidation's stale not-built banner,
catalog provider construction/options and eight-name registry examples, and the agent satellite's
registry configuration. Labeled the original DecisionMaker design and TypeSafe relocation table as
historical, with current-surface pointers; aligned the design index. The Kev README now correctly
says that leaving autoStart unset performs no lifecycle probe. Fresh spur-check and build pass;
full evidence is in `.spur/run/0127-verify-answer.txt` and `.spur/run/0127-verdict.json` (line 1 onward).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/ai-decision/package.json:53-59`; static-audit.log verifies exactly ten workspace packages and no retired package or old dependency in manifests, paths or lockfile. Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0127-verify-answer.txt` line 1 onward and `.spur/run/0127-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `AGENTS.md:20-36`, `README.md:66` describe one decision plane and the eight providers; retired standalone package rows are absent. |
| R3 | MET | `docs/00_ADR.md:918-967` records built ADR-043/044/045 and dated supersession notes; original ADR bodies remain historical. |
| R4 | MET | `docs/03_ARCHITECTURE.md:17-50`, `docs/04_DESIGN.md:25-34`, `docs/design/ai-decision-consolidation.md:3-11`, `docs/design/ai-decision-catalog.md:24-31` describe built ownership. Fixed stale catalog options, agent registry examples and original-design labeling; superseded satellites retain history. |
| R5 | MET | `packages/ai-decision/README.md:23-97` documents built-ins, env and local setup; `packages/ai-runner/README.md:750` points to the new owner. |
| R6 | MET | `CHANGELOG.md:11-69` contains the breaking migration table and historical upstream-version record. Workspace manifests remain at the existing version; no release mutation performed. |
| R7 | MET | Fresh bun run spur-check and bun run build logs under verification run `.spur/run/verify-0123-0130` lines 1 onward; git diff --check is clean and changes are scoped to this batch. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — The five per-backend packages are retired from the workspace | MET | command | `packages/ai-decision/package.json:53-59`; static-audit.log verifies exactly ten workspace packages and no retired package or old dependency in manifests, paths or lockfile. |
| AC2 — ADRs and docs record the consolidation with migration notes | MET | command | `docs/00_ADR.md:918-967` records built ADR-043/044/045 and dated supersession notes; original ADR bodies remain historical. `docs/03_ARCHITECTURE.md:17-50`, `docs/04_DESIGN.md:25-34`, `docs/design/ai-decision-consolidation.md:3-11`, `docs/design/ai-decision-catalog.md:24-31` describe built ownership. Fixed stale catalog options, agent registry examples and original-design labeling; superseded satellites retain history. Static audit and changelog rule pass. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0127 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/` holds exactly 10 entries and none of the five retired packages; `bun.lock` names none of them nor `@johnhenry/laya`; the correction-8 sweep returns only the intentional historical classes (dated plans, superseded satellites, ADR bodies, generated feature/design rows). |
| R2 | MET | `AGENTS.md:19` adds the `ts-ai-decision` row (five retired rows gone); `README.md` graph and blurbs describe the 10-package shape. |
| R3 | MET | `docs/00_ADR.md`: ADR-043/044/045 `Accepted (built)`; dated `Superseded in part by …` lines under ADR-027/028/029/037/039/041/042; bodies untouched. |
| R4 | MET | `docs/03_ARCHITECTURE.md:17` new decision-plane section, retired package sections removed; `docs/04_DESIGN.md:26-34` rows flipped; consolidation satellite `built`; four satellites `superseded` + pointer; three live satellites updated in place; features regenerated. |
| R5 | MET | `packages/ai-decision/README.md` (contract, eight built-ins + env table, kev-local, laya-local, registry, extension point, TypeSafe provider) and `packages/ai-runner/README.md` (pointer + agent seam). |
| R6 | MET | `CHANGELOG.md` 0.9.0 with the breaking migration table, upstream versions and citations; no manifest touched. |
| R7 | MET | `bun run spur-check` clean (both rule presets, 60/60 fixture pairs) and `bun run build` green; `git status` limited to this task's files. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — The five per-backend packages are retired from the workspace | MET | command+static-ref | `bun run spur-check`/`bun run build` over 10 packages; `ls packages`; clean `bun.lock` grep; AGENTS.md/README tables |
| AC2 — ADRs and docs record the consolidation with migration notes | MET | command+static-ref | `bun run spur-check` green (incl. the changelog-claim-citation rule over the 0.9.0 section); ADR built statuses + dated superseded lines; 03 decision-plane section; 04 index rows |

#### SECUA

- **Security** — documentation only; the one code change (the fm platform message) leaks nothing.
- **Correctness of claims** — every migration row names the live symbol or path that replaced the old
  one; each claim bullet in the 0.9.0 section carries one `<!-- src: … -->` anchor, and the
  changelog-claim-citation rule passes.
- **Maintainability** — the retired satellites are marked, not rewritten, so history stays auditable
  while the live surface is documented once (no duplicated statements between 03, 04 and the READMEs).

#### Architecture depth

The doc set now has one owner per fact: ADRs own the decisions (with superseded lines), 03 owns the
mechanism, 04 indexes the surfaces, the package READMEs own usage, and the CHANGELOG owns migration.
The retired material is quarantined behind `status: superseded` instead of deleted, so a reader can
still follow why the plane collapsed into one package.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P4 | `docs/plans/*` and superseded satellite bodies keep the retired names on purpose. | accepted (99 §5/§6.1: dated working documents and history are immutable) |
| P4 | The 0.9.0 section is written but nothing is bumped or published. | accepted (release is operator-run via `bump-ver`) |
| P4 | npm deprecation of the five `0.8.9` packages is O6. | accepted (out of scope) |

No open P1–P3. Verification evidence: `bun run spur-check` clean (551 files, 14 typechecks, both rule
presets, 60/60 rule-fixture pairs) and `bun run build` green for all 10 packages.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T00:28:10.705Z todo → wip (system)
- 2026-12-03T00:29:34.015Z wip → testing (system)
- 2026-12-03T00:29:34.906Z testing → done (system)

