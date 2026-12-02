---
schema_version: 1
name: Document and run npm deprecation of the five retired decision packages
status: todo
template: feature-impl
created_at: 2026-12-02T21:11:07.421Z
updated_at: "2026-12-02T21:57:11.173Z"
feature_id: O6
priority: P2
tags:
  - release
  - npm
  - ai-decision

estimate_hours: 1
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

- [ ] R1. Add a `## Retiring a package` section to docs/PACKAGE_RELEASE.md, after the bootstrap section. In order, it covers:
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
- [ ] R2. The CHANGELOG 0.9.0 section opened by 0127 gains one bullet: the five packages will be deprecated on npm after the release, pointing to @gobing-ai/ts-ai-decision. It carries exactly one `<!-- src: docs/PACKAGE_RELEASE.md:<line> -->` anchor, per `changelog-claim-citation`.
- [ ] R3. This step is run by the operator, never by the agent: the agent never runs `npm login`, `npm deprecate` or `npm unpublish`. After 0.9.0 is published, the operator runs the preconditions, then the five commands, then the verification. The `npm view … deprecated` output for each package is recorded in the task's Solution section.

### Acceptance Criteria

- [ ] AC1 — PACKAGE_RELEASE.md documents a repeatable, reversible package retirement procedure
- [ ] AC2 — Every retired decision package is deprecated on npm with a pointer to ts-ai-decision
- [ ] AC3 — Deprecation is refused until its preconditions hold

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
