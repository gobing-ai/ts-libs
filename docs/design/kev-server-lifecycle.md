---
name: Opt-in managed local Kev server for kev-local
status: built
updated_at: 2026-12-03
adr: ADR-046
feature: O5
---

# Opt-In Managed Local Kev Server for `kev-local`

(built 2026-12-02, extended 2026-12-03 — ADR-046 + amendment; tasks 0126/0128/0129/0132.) Feature O5.

## Surface

```typescript
export interface KevServerOptions {
    /** Kev checkout (must contain pyproject.toml). Required. */
    kevDir: string;
    /** Hub id (owner/name[@rev]) or an existing local run dir. Default 'jaredpalmer/kev-0.8b'. */
    run?: string;
    /** uv executable; default 'uv' (launchd/systemd PATHs often lack ~/.local/bin). */
    uvPath?: string;
    host?: string;            // default '127.0.0.1'
    port?: number;            // default 8008
    /** When not the placeholder 'local', exported to the child as KEV_API_KEY. */
    apiKey?: string;
    /** Default 600_000: first run downloads the checkpoint. */
    readyTimeoutMs?: number;
    pollIntervalMs?: number;  // default 500
    killGraceMs?: number;     // default 5_000
    outputLines?: number;     // ring-buffer size, default 200
    executor?: ProcessExecutor; // default: new NodeProcessExecutor()
    fetch?: typeof fetch;
    fileSystem?: FileSystem;    // default: createNodeFileSystem()
    env?: Record<string, string>;
    /**
     * Fired once, synchronously, right after the spawn and before readiness polling (task 0132 R3),
     * so a consumer supervisor can record or reap the child. Never called for a reused server or a
     * pid-less spawn; an error it throws is swallowed. Additive: ADR-046 amendment 2026-12-03.
     */
    onSpawn?: (child: { pid: number; exited: Promise<number | null> }) => void;
}
export interface KevServerHandle {
    readonly baseURL: string;
    readonly pid: number | null;   // null when reused
    readonly reused: boolean;
    readonly exited: Promise<number | null>;
    output(): readonly string[];   // last N lines, stdout+stderr interleaved
    dispose(): Promise<void>;      // idempotent
}
export function startKevServer(options: KevServerOptions): Promise<KevServerHandle>;
```

The built-in option is `BuiltinProviderOptions['kev-local'] = KevProviderOptions & { autoStart?: KevServerOptions }`.

## Lifecycle

1. **Validate.** A missing `kevDir` or a missing `pyproject.toml` (via ts-runtime FileSystem) → `DecisionConfigError('kevDir')`. The `run` value is not validated here. Step 3 passes `--fallback <run>`, so upstream can never silently serve `runs/smoke` (kev/serve.py:333-340); a bad run surfaces as an early exit carrying the output tail.
2. **Probe.** `GET {baseURL}/v1/models` once. On a 200, return `{ reused: true }` with `dispose` as a no-op. One `readyTimeoutMs` deadline covers this probe and the readiness polls; timeout or child exit aborts any pending probe.
3. **Spawn.** `executor.runStreaming({ command: uvPath, args: ['run','--extra','serve','python','-m','kev.serve','--run',run,'--fallback',run,'--host',host,'--port',String(port)], cwd: kevDir, env, label: 'kev.serve' })`. Start draining stdout and stderr immediately into a line ring buffer, so a full pipe can never stall the child.
4. **Wait.** Race these three:
   - poll `/v1/models` every `pollIntervalMs`, where a 200 means ready;
   - `exited` → `DecisionConnectionError('kev.serve exited (<code>) before ready: <tail>')`;
   - the deadline → kill (step 5), then `DecisionConnectionError('kev.serve not ready after <ms>: <tail>')`.

   Connection-refused errors during polling are expected, not failures.
5. **Dispose.** If not already exited: `kill('SIGTERM')`, then wait on `exited` up to `killGraceMs`, then `kill('SIGKILL')`. Memoise the promise so repeated calls share it.

## Containment

Verified on 2026-12-02 with uv 0.11.28 on macOS (python child plus a `sleep` grandchild):
- SIGTERM to the `uv` pid is forwarded to python, and python's handler reaps its child. No survivor.
- SIGKILL to the `uv` pid leaves python and the grandchild running.

`dispose` therefore relies on SIGTERM. The SIGKILL escalation (after `killGraceMs`) reaches only `uv`, which is the known ceiling. It fires only when python ignores SIGTERM for the whole grace period. Before uvicorn starts, python's default SIGTERM action exits; after it starts, uvicorn shuts down gracefully.

The upgrade is a process-group option on `ProcessExecutor.runStreaming` (today a plain `Bun.spawn`, `packages/runtime/src/process-executor.ts:436-480`). That is a shared ts-runtime change, so it needs operator approval.

`ProcessExecutor.run` already owns group kill (`signal` plus `timeout: null`). It is not used here because its buffered result keeps all output in memory up to execa's `maxBuffer` (100 MB) and then aborts the stream, which does not suit a long-lived server.

## Registry integration

The `kev-local` factory is:

```ts
async () => {
  const o = providerOptions['kev-local'] ?? {};
  const server = o.autoStart ? await startKevServer({ apiKey: o.apiKey, ...o.autoStart }) : undefined;
  const provider = createKevProvider({ ...o, baseURL: server?.baseURL ?? o.baseURL ?? env.KEV_BASE_URL });
  return createDecisionMaker({ provider: { ...provider, dispose: async () => { await provider.dispose?.(); await server?.dispose(); } } });
}
```

- **Memoisation.** The registry's existing memoisation gives exactly one server per registry. A failed start is not memoised, so the next resolve retries (registry.ts:95-101).
- **Failure classification.** A start failure is a factory throw outside `ask`, which the hub reports as `no-backend` (hub.ts:592-596). `maker.dispose()` awaits the provider's dispose (decision-maker.ts:281-282), so it resolves after the server exits.

## Testing

- **Unit (injected executor + fetch):** argv, cwd, env (`KEV_API_KEY`); readiness ordering; early exit; timeout and kill; reuse; validation with zero spawns; idempotent dispose; the autoStart single-start and dispose wiring.
- **E2E (real `NodeProcessExecutor`, fake server):** a fixture `tests/fixtures/fake-kev/` holds a `pyproject.toml` and a Bun/Python script that floods the pipe, binds `/v1/models`, and spawns a grandchild. It proves drain, readiness and no-orphan behaviour. It runs in the normal suite and needs a short timeout.
- **Live (opt-in):** `KEV_LIVE_DIR=<checkout>` runs a real `kev.serve` and asks one noul question. Without it the probe returns early and records `skipReason` in `.spur/run/0128-kev-server-e2e.json` — a `.skip` would hide why, and stdout would pollute the full-suite output.
