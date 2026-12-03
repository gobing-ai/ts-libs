---
schema_version: 1
id: "O5"
name: "Managed local Kev server lifecycle for kev-local"
status: done
priority: P2
tags: []
created_at: "2026-12-02T19:52:28.125Z"
updated_at: "2026-12-03T03:14:30.452Z"
---

# O5: Managed local Kev server lifecycle for kev-local

## Goal

Let a caller opt into a library-owned local Kev server for `kev-local`. `ts-ai-decision` spawns `kev.serve` from a caller-supplied Kev checkout through the `ts-runtime` ProcessExecutor, waits until it answers `GET /v1/models`, and stops it on dispose. The result: a local fallback chain such as `['kev-local', 'llm-agent']` needs no hand-run server, and the default (caller-run server, ADR-045) is unchanged.

## Scope

- In: `startKevServer` (spawn via `ProcessExecutor.runStreaming`, readiness poll on `/v1/models`, idempotent SIGTERM→SIGKILL dispose, bounded output drain, reuse of an already-running server).
- In: the opt-in `providerOptions['kev-local'].autoStart` on the registry built-in, tying server dispose to the maker.
- In: guards for a missing checkout and for a non-hub `--run` value (upstream silently falls back to `runs/smoke`); `KEV_API_KEY` pass-through.
- In: an E2E check against a fake server script proving no orphaned grandchild after dispose; an opt-in live test against a real Kev.
- In: a dated ADR-045 amendment and the ai-decision README section.
- Out: cloning the Kev repo, installing uv/Python, and pre-downloading weights.
- Out: crash supervision/restart and sharing one server across processes.
- Out: a Windows-specific kill path.

## Acceptance Criteria

```gherkin
Feature: Managed local Kev server lifecycle for kev-local

  @core
  Scenario: R1 — startKevServer spawns kev.serve through ProcessExecutor and resolves once /v1/models answers
    # covers: I1, I2
    Given a Kev checkout directory and an injected ProcessExecutor and fetch
    When startKevServer({ kevDir }) is awaited
    Then runStreaming is called with command uv and args run --extra serve python -m kev.serve --run jaredpalmer/kev-0.8b --host 127.0.0.1 --port 8008 in kevDir
    And the promise resolves with baseURL http://127.0.0.1:8008 only after GET /v1/models returns 200

  @edge
  Scenario: R2 — Early exit or readiness timeout fails with DecisionConnectionError and leaves no child running
    # covers: I2, I4
    Given a server process that exits before readiness, or never answers within readyTimeoutMs
    When startKevServer is awaited
    Then it rejects with DecisionConnectionError whose message carries the capped tail of the child's stderr
    And on timeout the child is killed before the rejection settles

  @core
  Scenario: R3 — dispose stops the server with SIGTERM then SIGKILL, idempotently, without orphaning the python child
    # covers: I3, I8
    Given a running server started from a fake kev.serve script that spawns a grandchild
    When dispose() is called twice
    Then SIGTERM is sent, SIGKILL follows after killGraceMs if the child is still alive, and both calls resolve after exit
    And no process from the spawned tree is alive afterwards when the server honours SIGTERM (uv forwards it; a SIGKILL of uv alone is the documented ceiling)

  @edge
  Scenario: R4 — Server output is drained into a bounded buffer so a chatty server never blocks
    # covers: I4
    Given a fake server that writes more than the OS pipe buffer to stdout and stderr before binding
    When startKevServer is awaited
    Then it still becomes ready and the handle exposes only the last N output lines

  @edge
  Scenario: R5 — Misconfiguration is rejected before any spawn
    # covers: I6
    Given kevDir missing or without pyproject.toml
    When startKevServer is called
    Then it rejects with DecisionConfigError and runStreaming is never called
    And a bad run value is never silently replaced, because the spawn passes --fallback equal to --run so upstream exits instead of serving runs/smoke

  @edge
  Scenario: R6 — An already-running server at baseURL is reused instead of spawned
    # covers: I7
    Given GET /v1/models at the target baseURL already returns 200
    When startKevServer is awaited
    Then no process is spawned, the handle reports reused true, and dispose is a no-op

  @core
  Scenario: R7 — kev-local autoStart starts the server on first resolve and stops it with the maker
    # covers: I5, I9
    Given a DecisionMakerRegistry with providerOptions kev-local autoStart set and an apiKey other than the placeholder
    When kev-local is resolved twice and asked, then the maker is disposed
    Then exactly one server is started with KEV_API_KEY in its env, requests carry that bearer key, and dispose stops the server
    And without autoStart resolving kev-local spawns nothing, and a failed start makes the hub report no-backend

  @core
  Scenario: R8 — ADR-045 and the ai-decision README record opt-in lifecycle ownership
    # covers: I10
    Given docs/00_ADR.md and packages/ai-decision/README.md
    When a reader looks up kev-local
    Then a dated ADR-045 amendment states the library owns the Kev process only under autoStart or startKevServer
    And the README documents kevDir, the uv --extra serve prerequisite, readiness timeout guidance for first-run downloads, and the launchd/systemd production alternative
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0128 | Add startKevServer with readiness wait and contained dispose | done |
| 0129 | Wire kev-local autoStart into the registry and document ADR-046 | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-03T01:23:34.495Z backlog → active (system)
- 2026-12-03T03:14:30.085Z active → verifying (system)
- 2026-12-03T03:14:30.452Z verifying → done (system)

