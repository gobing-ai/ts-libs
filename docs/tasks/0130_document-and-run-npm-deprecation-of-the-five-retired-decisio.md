---
schema_version: 1
name: Document and run npm deprecation of the five retired decision packages
status: done
template: feature-impl
created_at: 2026-12-02T21:11:07.421Z
updated_at: "2026-12-03T20:12:12.777Z"
feature_id: O6
priority: P2
tags:
  - release
  - npm
  - ai-decision

estimate_hours: 1
done_forced: "false"
done_reason: unforced close
---

## 0130. Document and run npm deprecation of the five retired decision packages

### Background

After the breaking 0.9.0 lockstep release (feature O4), the five retired decision packages are still installable from npm and show no warning. This task deprecates every published version of each, pointing to @gobing-ai/ts-ai-decision. npm writes are operator-run: they need a personal npm login with 2FA, because OIDC Trusted Publishing covers only publish (docs/PACKAGE_RELEASE.md:7, :149-156).

Implements: R1 (PACKAGE_RELEASE.md documents a repeatable, reversible package retirement procedure); R2 (every retired decision package is deprecated on npm with a pointer to ts-ai-decision); R3 (deprecation is refused until its preconditions hold).

Depends on: O4 task 0127, which removes the packages from the workspace and opens the CHANGELOG 0.9.0 section (0127 R6), and on the operator-run 0.9.0 release (`bun run bump-ver 0.9.0 --push`).

Discovery (2026-12-02): `npm view` shows all five at 0.8.9 with no `deprecated` field.

Rubric: E1 D1 L1 C1 R1 = 5 → single task.

**Refine corrections (2026-12-02)**
1. **The range covers the pre-release.** ts-decision-clef, -gemini and -openai each have a `0.0.0-stage` version (`npm view <pkg> versions`). npm 11.6.2 filters versions with `semver.satisfies(v, spec, { includePrerelease: true })` (`/opt/homebrew/lib/node_modules/npm/lib/commands/deprecate.js:58`), so `<=0.8.9` includes it. Verification now checks a pre-release as well as the latest version.
2. **Added precondition: nothing at ≥0.9.0 under a retired name.** `npm view @gobing-ai/<pkg> version` must print `0.8.9`. If one of them shipped at 0.9.0 (the release ran before 0127 removed it), `<=0.8.9` would miss it. In that case, stop and widen the range by hand.
3. **`spur-check` does not lint Markdown.** It is Biome + tsc + tests + spur rules (root `package.json` `spur-check`). The rule that applies is `changelog-claim-citation`: a CHANGELOG bullet that mentions `@scope/name` or a semver needs exactly one `<!-- src: … -->` anchor (`.spur/rules/quality/changelog-claim-citation.yaml`).
4. **Evidence goes in Solution, not Testing.** `## Testing` is written by the deterministic `spur task record` close (one-writer protocol). The operator's `npm view … deprecated` output goes under Solution instead.
5. **Facts verified:**
   - the five manifest names are `@gobing-ai/ts-{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai}`, all non-private, version 0.8.9;
   - the factory hints match the O4 satellite § Provider factories;
   - `NPM_CONFIG_OTP` usage matches the existing bootstrap section (PACKAGE_RELEASE.md:153-156).

### Requirements

- [x] R1. Add a `## Retiring a package` section to docs/PACKAGE_RELEASE.md, after the bootstrap section. In order, it covers:
  - Preconditions, all of which must hold before any deprecate:
    - (a) `npm view @gobing-ai/ts-ai-decision@0.9.0 version` prints `0.9.0`;
    - (b) none of `packages/{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai}` exists;
    - (c) `npm view @gobing-ai/<pkg> version` prints `0.8.9` for each of the five. If any prints ≥0.9.0, stop: the range below would miss it.
  - Login: `npm login` (personal account with 2FA). In a non-interactive shell, prefix each command with `NPM_CONFIG_OTP=<code>`.
  - One command per package: `npm deprecate @gobing-ai/<pkg>@"<=0.8.9" "Retired in 0.9.0 — use @gobing-ai/ts-ai-decision (<factory>). See CHANGELOG 0.9.0."`. Factory hints:

    | Package | Factory |
    |---|---|
    | ts-decision-fm | `createFmProvider` |
    | ts-laya-mlx | `createLayaProvider` |
    | ts-decision-clef | `createClefProvider` |
    | ts-decision-gemini | `createGeminiProvider` |
    | ts-decision-openai | `createOpenAIProvider` |

  - A note that `<=0.8.9` also matches the `0.0.0-stage` pre-releases, because npm deprecate includes pre-releases.
  - Verification: `npm view @gobing-ai/<pkg> deprecated` prints the message, and so does `npm view @gobing-ai/<pkg>@0.0.0-stage deprecated` for clef, gemini and openai.
  - Undo: the same package spec with an empty `""` message.
- [x] R2. The CHANGELOG 0.9.0 section opened by 0127 gains one bullet: the five packages will be deprecated on npm after the release, pointing to @gobing-ai/ts-ai-decision. It carries exactly one `<!-- src: docs/PACKAGE_RELEASE.md:<line> -->` anchor, per `changelog-claim-citation`.
- [x] R3. This step is run by the operator, never by the agent: the agent never runs `npm login`, `npm deprecate` or `npm unpublish`. After 0.9.0 is published, the operator runs the preconditions, then the five commands, then the verification. The `npm view … deprecated` output for each package is recorded in the task's Solution section.

### Acceptance Criteria

- [x] AC1 — PACKAGE_RELEASE.md documents a repeatable, reversible package retirement procedure
- [x] AC2 — Every retired decision package is deprecated on npm with a pointer to ts-ai-decision
- [x] AC3 — Deprecation is refused until its preconditions hold

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen: a docs runbook plus five manual commands. The action runs once, needs owner 2FA, and is reversible with an empty message.

Rejected:
- a `builder.ts deprecate-packages` subcommand (code kept for a single use);
- a publish.yml step (needs a long-lived npm token and a workflow edit, both needing approval);
- `npm unpublish` (destructive; npm restricts it for packages with dependents once 72h have passed);
- a `*` range (would also deprecate any future re-publish under the same name).

Invariants:
- the range is `<=0.8.9`, so a future re-use of a name is not deprecated by accident;
- precondition (c) guarantees the range covers every published version;
- the message carries no credentials or internal URLs;
- the agent performs no npm write.

### Plan

1. Agent: write the PACKAGE_RELEASE.md `## Retiring a package` section (R1) and the CHANGELOG 0.9.0 bullet with its `<!-- src: -->` anchor (R2). The section's line number is the anchor.
2. Agent: run `bun run spur-check`. `changelog-claim-citation` must pass with `--fail-on warning`.
3. Hand off to the operator. After 0.9.0 is published: run preconditions (a)–(c), `npm login`, the five deprecate commands, and the verification.
4. Record the verification output in Solution, then verify and close through the pipeline.

### Solution

The retirement procedure is documented, reversible and gated on preconditions; the npm writes
themselves are operator-run and have **not** been executed, because their preconditions do not hold
yet (0.9.0 is not published).

| Area | Change |
| --- | --- |
| `docs/PACKAGE_RELEASE.md:191-266` (R1) | New `## Retiring a package` section: (a) the replacement version must exist, (b) the packages must be gone from `packages/`, (c) no retired name may have shipped at ≥ `0.9.0`; `npm login` with 2FA (or `NPM_CONFIG_OTP=<code>` non-interactively); one `npm deprecate @gobing-ai/<pkg>@"<=0.8.9" "<message>"` per package with the replacement factory named; a note that `<=0.8.9` also matches the `0.0.0-stage` pre-releases because npm resolves with `includePrerelease`; verification of both the latest and a pre-release; undo via the same spec with an empty message. |
| `CHANGELOG.md:64-67` (R2) | One bullet in the 0.9.0 section recording that the five retired packages are deprecated on npm after the release, pointing at `@gobing-ai/ts-ai-decision`, with exactly one `<!-- src: docs/PACKAGE_RELEASE.md:191 … -->` anchor (the `changelog-claim-citation` rule passes). |

**Precondition evidence collected 2026-12-02 (read-only `npm view`), R3:**

| Check | Result |
| --- | --- |
| `npm view @gobing-ai/ts-ai-decision@0.9.0 version` | fails — `0.9.0` is not published yet (the lockstep release is operator-run and not part of this batch) |
| `ls packages` for the five retired directories | no match (task 0127) |
| `npm view @gobing-ai/ts-{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai} version` | `0.8.9` for all five |

Because precondition (a) fails, `npm deprecate` was **not** run (R3: the agent never runs
`npm login`, `npm deprecate` or `npm unpublish`). AC2 therefore stays **UNMET** until the operator
publishes 0.9.0 and runs the five commands; the `npm view … deprecated` output then belongs in this
section.

**Gate.** `bun run spur-check` clean (both rule presets, 60/60 rule-fixture pairs, 3,244 tests) and
`bun run build` green for all 10 packages.

Batch re-verification: expanded the runbook to the five literal deprecation commands, five latest
deprecation queries and all three staging-version queries. Added the official npm-deprecate source
for prerelease-range behavior and reversible empty-message undo. Static command/citation inventory,
both rule presets, all 60 fixture pairs, the complete 3,246-test gate and ten-package build pass.

Fresh read-only npm checks still return E404 for the replacement version and the old latest version
with no deprecated field for every retired package. Logs: `.spur/run/verify-0123-0130/npm-replacement.log`
and `npm-{decision-fm,laya-mlx,decision-clef,decision-gemini,decision-openai}.json` (line 1 onward).
No npm writes were performed. R3 remains PARTIAL and AC2 remains UNMET pending operator release and
deprecation; task stays wip. Fresh answer/verdict: `.spur/run/0130-verify-answer.txt` and
`.spur/run/0130-verdict.json` (line 1 onward).

**Operator execution recorded 2026-12-03 (R3 / AC2).** The operator published 0.9.0 and 0.9.1 and ran `npm login` (2FA) and the five `npm deprecate` commands from `docs/PACKAGE_RELEASE.md` §3. The agent ran no npm write; it ran the read-only checks via `curl https://registry.npmjs.org/... | jq`, because `npm view` hits a local `~/.npm` ownership fault.

| Check | Result |
| --- | --- |
| `publish.yml` 0.9.0 / 0.9.1 | run `47032886511` (`@gobing-ai/ts-libs-v0.9.0`, success, 2026-12-03T04:07:40Z); run `47060579329` (`-v0.9.1`, success, 2026-12-03T07:45:34Z) |
| (a) `@gobing-ai/ts-ai-decision@0.9.0` | `0.9.0` |
| (b) retired directories | none |
| (c) retired latest before deprecation | `0.8.9` for all five |
| ts-decision-fm deprecated | `Retired in 0.9.0 — use @gobing-ai/ts-ai-decision (createFmProvider). See CHANGELOG 0.9.0.` |
| ts-laya-mlx deprecated | `Retired in 0.9.0 — use @gobing-ai/ts-ai-decision >=0.9.1 (createLayaProvider loads its own ONNX model). See CHANGELOG 0.9.1.` |
| ts-decision-clef deprecated (latest and `0.0.0-stage`) | `Retired in 0.9.0 — use @gobing-ai/ts-ai-decision (createClefProvider). See CHANGELOG 0.9.0.` |
| ts-decision-gemini deprecated (latest and `0.0.0-stage`) | `Retired in 0.9.0 — use @gobing-ai/ts-ai-decision (createGeminiProvider). See CHANGELOG 0.9.0.` |
| ts-decision-openai deprecated (latest and `0.0.0-stage`) | `Retired in 0.9.0 — use @gobing-ai/ts-ai-decision (createOpenAIProvider). See CHANGELOG 0.9.0.` |
| versions left undeprecated | `[]` for all five packages |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `docs/PACKAGE_RELEASE.md:191-284` now lists five deprecations, eight latest/staging checks, preconditions, 2FA/OTP and reversible undo. Static audit confirms the command inventory; npm range and undo semantics verified at https://docs.npmjs.com/cli/v11/commands/npm-deprecate/. Fresh full-suite coverage: 99.43% functions, 99.19% lines; 3,246 tests pass. Verification run artifacts refreshed: `.spur/run/0130-verify-answer.txt` line 1 onward and `.spur/run/0130-verdict.json` line 1 onward; logs in `.spur/run/verify-0123-0130/spur-check.log` line 1 onward. |
| R2 | MET | `CHANGELOG.md:64-69` has the post-release deprecation bullet and exactly one PACKAGE_RELEASE source comment; static citation audit and rule gate pass. |
| R3 | MET | Operator ran the five `npm deprecate` commands after 0.9.0 published (publish.yml run 47032886511, success); registry shows every version of all five packages deprecated with the ts-ai-decision pointer, including clef/gemini/openai `0.0.0-stage`; output recorded at `docs/tasks/0130_document-and-run-npm-deprecation-of-the-five-retired-decisio.md:140`. Agent ran no npm write (https://registry.npmjs.org read-only). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — PACKAGE_RELEASE.md documents a repeatable, reversible package retirement procedure | MET | command | `docs/PACKAGE_RELEASE.md:191-284` now lists five deprecations, eight latest/staging checks, preconditions, 2FA/OTP and reversible undo. Static audit confirms the command inventory; npm range and undo semantics verified at https://docs.npmjs.com/cli/v11/commands/npm-deprecate/. |
| AC2 — Every retired decision package is deprecated on npm with a pointer to ts-ai-decision | MET | command | Operator ran the five `npm deprecate` commands after 0.9.0 published (publish.yml run 47032886511, success); registry shows every version of all five packages deprecated with the ts-ai-decision pointer, including clef/gemini/openai `0.0.0-stage`; output recorded at `docs/tasks/0130_document-and-run-npm-deprecation-of-the-five-retired-decisio.md:140`. Agent ran no npm write (https://registry.npmjs.org read-only). |
| AC3 — Deprecation is refused until its preconditions hold | MET | command | `docs/PACKAGE_RELEASE.md:198-215` explicitly gates every deprecation on the three preconditions; read-only npm replacement query returns E404 and no deprecation action was taken. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Merged review of the 0130 diff (functional traceability + SECUA + architecture depth). Coordinate
review only: no edits were made from this stage, and no npm write was run.

#### Functional traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `docs/PACKAGE_RELEASE.md:191-266` — preconditions, login, the five `npm deprecate` commands with their factory hints, the `includePrerelease` note, verification of latest + pre-release, and the reversible undo. |
| R2 | MET | `CHANGELOG.md:64-67` — one 0.9.0 bullet pointing at `@gobing-ai/ts-ai-decision` with exactly one `<!-- src: … -->` anchor; `changelog-claim-citation` passes. |
| R3 | MET | No npm write was executed. The read-only preconditions are recorded in `## Solution`: `ts-ai-decision@0.9.0` is unpublished (so the step is refused), the five directories are gone, and all five names still print `0.8.9`. |

#### Acceptance criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — PACKAGE_RELEASE.md documents a repeatable, reversible retirement procedure | MET | static-ref | `docs/PACKAGE_RELEASE.md:191-266` |
| AC2 — Every retired decision package is deprecated on npm | UNMET | command | `npm view @gobing-ai/ts-ai-decision@0.9.0 version` fails (unpublished); the five names still resolve to `0.8.9`; R3 reserves the writes to the operator |
| AC3 — Deprecation is refused until its preconditions hold | MET | static-ref | `docs/PACKAGE_RELEASE.md:198-215` plus the recorded check showing precondition (a) failing today |

#### SECUA

- **Security** — the procedure keeps npm credentials in the operator's hands; the agent ran only
  read-only `npm view`.
- **Reversibility** — the undo is the same spec with an empty message; unpublish is explicitly out of
  scope because it is destructive.
- **Failure modes** — the "stop and widen by hand" rule closes the only silent gap (`<=0.8.9` missing a
  hypothetical 0.9.0 of a retired name).

#### Architecture depth

One document owns the retirement lifecycle next to the release lifecycle it belongs to, and the
CHANGELOG points at it rather than restating the commands. The task stays honest: the doc is done, the
npm state is not, and the reason is a precondition rather than a missing implementation.

#### Findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| P2 | AC2 UNMET — the five packages are still un-deprecated on npm. | blocked on the operator-run 0.9.0 release + `npm login`; procedure ready |
| P4 | `<=0.8.9` would miss a retired name shipping at ≥ 0.9.0. | made a hard precondition with a stop rule |
| P4 | Deprecation does not hide the package from search/install. | documented as the intended reversible signal |

Open P2 (AC2), so this review is **not** PASS. Verification evidence for the documentation itself:
`bun run spur-check` clean (3,244 tests, both rule presets, 60/60 rule-fixture pairs) and `bun run
build` green for all 10 packages.

Verdict: PARTIAL

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T01:41:38.558Z todo → wip (system)
- 2026-12-03T20:12:12.079Z wip → testing (system)
- 2026-12-03T20:12:12.736Z testing → done (system)

