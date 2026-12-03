/**
 * Opt-in, library-owned Kev server lifecycle (ADR-046) — `startKevServer` spawns
 * `uv run --extra serve python -m kev.serve` in a caller-supplied checkout through ts-runtime's
 * `ProcessExecutor.runStreaming`, waits until `GET /v1/models` answers 200, and returns a handle
 * whose `dispose` stops the server.
 *
 * Every effect goes through an injected port (`executor`, `fileSystem`, `fetch`), so the module
 * imports no platform API and the tests never spawn, poll or read the disk for real.
 */

import {
    createNodeFileSystem,
    type FileSystem,
    NodeProcessExecutor,
    type PipeProcess,
    type ProcessExecutor,
} from '@gobing-ai/ts-runtime';
import { DecisionConfigError, DecisionConnectionError } from '../contract/errors';

/** Construction options for {@link startKevServer}. Every field has a default except `kevDir`. */
export interface KevServerOptions {
    /** Kev checkout holding `pyproject.toml`; the child's cwd. Required. */
    kevDir: string;
    /** Run identifier passed as `--run` and `--fallback` (the latter removes upstream's silent swap). */
    run?: string;
    /** Bind host. Default `127.0.0.1`. */
    host?: string;
    /** Bind port. Default `8008`. */
    port?: number;
    /** Bearer the provider uses; exported to the child as `KEV_API_KEY` unless it is absent or `'local'`. */
    apiKey?: string;
    /** Extra child environment, merged over the inherited one. */
    env?: Record<string, string | undefined>;
    /** `uv` executable. Default `'uv'` (launchd/systemd PATHs often lack `~/.local/bin`). */
    uvPath?: string;
    /** Readiness budget. Default `600_000` ms. */
    readyTimeoutMs?: number;
    /** Readiness poll interval. Default `500` ms. */
    pollIntervalMs?: number;
    /** Grace between SIGTERM and SIGKILL on dispose. Default `5_000` ms. */
    killGraceMs?: number;
    /** Ring-buffer capacity for drained output lines. Default `200`. */
    outputLines?: number;
    /** Process seam. Default `new NodeProcessExecutor()`. */
    executor?: ProcessExecutor;
    /** Filesystem seam for the `kevDir` guard. Default `createNodeFileSystem()`. */
    fileSystem?: FileSystem;
    /** HTTP seam for the readiness probe. Default the global `fetch`. */
    fetch?: typeof fetch;
    /**
     * Called once, synchronously, right after the child is spawned and **before** readiness polling
     * (task 0132 R3), so a consumer with its own process supervisor can record or reap it without
     * waiting up to `readyTimeoutMs`. Never called for a reused server, for a failed spawn, or for a
     * spawn that reports no pid; an error thrown here is swallowed, because a consumer bug must not
     * break startup. `exited` is the child's own promise.
     */
    onSpawn?: (child: { pid: number; exited: Promise<number | null> }) => void;
}

/** Handle to a started (or reused) Kev server. */
export interface KevServerHandle {
    /** Base URL the provider should target. */
    baseURL: string;
    /** Child pid, or `null` when an already-running server was reused. */
    pid: number | null;
    /** True when an existing server answered the probe and nothing was spawned. */
    reused: boolean;
    /** Settles with the child's exit code; never settles for a reused server. */
    exited: Promise<number | null>;
    /** A copy of the drained output ring buffer, oldest first. */
    output(): string[];
    /** Stop the server (SIGTERM, then SIGKILL after the grace period). Idempotent, never throws. */
    dispose(): Promise<void>;
}

/** Default `--run`/`--fallback` id: the kev-0.8b hub model. */
const DEFAULT_RUN = 'jaredpalmer/kev-0.8b';
const READINESS_PATH = '/v1/models';

/** Split a decoded chunk into lines, keeping a partial tail for the next chunk. */
function linesOf(chunk: string, carry: string): { lines: string[]; carry: string } {
    const parts = (carry + chunk).split('\n');
    const next = parts.pop() ?? '';
    return { lines: parts, carry: next };
}

/**
 * Start a Kev server, or reuse one already answering at `baseURL` (R6). Readiness is `GET /v1/models`
 * returning 200; the child's stdout/stderr are drained into a bounded ring so a chatty server can
 * never block on a full pipe (R4).
 */
export async function startKevServer(options: KevServerOptions): Promise<KevServerHandle> {
    const {
        kevDir,
        run = DEFAULT_RUN,
        host = '127.0.0.1',
        port = 8008,
        apiKey,
        env: extraEnv,
        uvPath = 'uv',
        readyTimeoutMs = 600_000,
        pollIntervalMs = 500,
        killGraceMs = 5_000,
        outputLines = 200,
    } = options;
    const executor = options.executor ?? new NodeProcessExecutor();
    const fileSystem = options.fileSystem ?? createNodeFileSystem();
    const doFetch = options.fetch ?? fetch;
    const baseURL = `http://${host}:${port}`;

    // R5: reject a misconfigured checkout before any probe or spawn.
    if (typeof kevDir !== 'string' || kevDir.length === 0 || !fileSystem.exists(`${kevDir}/pyproject.toml`)) {
        throw new DecisionConfigError(`kevDir must be a Kev checkout holding pyproject.toml: '${kevDir}'`, 'kevDir');
    }

    const controller = new AbortController();
    let stopReadiness!: () => void;
    const stopped = new Promise<false>((resolve) => {
        stopReadiness = () => {
            resolve(false);
            controller.abort();
        };
    });
    let timedOut = false;
    const timeoutError = (tail = ''): DecisionConnectionError =>
        new DecisionConnectionError(`kev.serve not ready after ${readyTimeoutMs} ms: ${tail}`);
    const timer = setTimeout(() => {
        timedOut = true;
        stopReadiness();
    }, readyTimeoutMs);
    const probe = async (): Promise<boolean> => {
        try {
            return await Promise.race([
                doFetch(`${baseURL}${READINESS_PATH}`, { signal: controller.signal }).then(
                    (response) => response.status === 200,
                ),
                stopped,
            ]);
        } catch {
            return false;
        }
    };

    try {
        // R6: reuse an already-running server instead of spawning a second one.
        if (await probe()) {
            return {
                baseURL,
                pid: null,
                reused: true,
                exited: new Promise<number | null>(() => undefined),
                output: () => [],
                dispose: async () => undefined,
            };
        }
        if (timedOut) throw timeoutError();

        // The pipe-options env is a string map, so an `undefined` entry means "not set" and is dropped.
        const childEnv: Record<string, string> = {};
        for (const [key, value] of Object.entries(extraEnv ?? {})) if (value !== undefined) childEnv[key] = value;
        if (apiKey !== undefined && apiKey !== 'local') childEnv.KEV_API_KEY = apiKey;

        let child: PipeProcess;
        try {
            child = executor.runStreaming({
                command: uvPath,
                args: [
                    'run',
                    '--extra',
                    'serve',
                    'python',
                    '-m',
                    'kev.serve',
                    '--run',
                    run,
                    '--fallback',
                    run,
                    '--host',
                    host,
                    '--port',
                    String(port),
                ],
                cwd: kevDir,
                ...(Object.keys(childEnv).length > 0 ? { env: childEnv } : {}),
                label: 'kev.serve',
            });
        } catch (cause) {
            throw new DecisionConnectionError(`kev.serve could not be spawned: ${String(cause)}`, { cause });
        }

        // R3: hand the pid to a supervisor before readiness, which can take up to `readyTimeoutMs`.
        // A spawn without a pid has nothing to supervise, and a consumer's throw is its own bug.
        if (child.pid !== null) {
            try {
                options.onSpawn?.({ pid: child.pid, exited: child.exited });
            } catch {
                // Swallowed on purpose: supervision is advisory, startup is not.
            }
        }

        // R4: drain immediately — a full 64 KB pipe would stall uvicorn.
        const ring: string[] = [];
        const push = (lines: string[]): void => {
            for (const line of lines) {
                if (line.length === 0) continue;
                ring.push(line);
                if (ring.length > outputLines) ring.splice(0, ring.length - outputLines);
            }
        };
        const drain = async (stream: ReadableStream<Uint8Array> | null): Promise<void> => {
            if (stream === null) return;
            const decoder = new TextDecoder();
            let carry = '';
            try {
                const reader = stream.getReader();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    const split = linesOf(decoder.decode(value, { stream: true }), carry);
                    carry = split.carry;
                    push(split.lines);
                }
                if (carry.length > 0) push([carry]);
            } catch {
                // A drain failure must never reject startKevServer or dispose (R4).
            }
        };
        const drained = Promise.all([drain(child.stdout), drain(child.stderr)]);

        let exitCode: number | null | undefined;
        const exited = child.exited.then((code) => {
            exitCode = code;
            stopReadiness();
            return code;
        });
        // Observe the exit for the readiness race without an unhandled rejection if the child is killed.
        void exited.catch(() => undefined);

        const tail = (): string => ring.slice(-20).join('\n');
        let disposed: Promise<void> | undefined;
        const disposeOnce = async (): Promise<void> => {
            if (exitCode !== undefined) return;
            try {
                child.kill('SIGTERM');
            } catch {
                return;
            }
            // ponytail: SIGKILL reaches only the uv pid, so a python grandchild can outlive a stuck
            // SIGTERM; upgrade is a process-group option on ts-runtime's runStreaming (out of scope, ADR-046).
            const grace = await Promise.race([
                exited.then(() => 'exited' as const),
                new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), killGraceMs)),
            ]);
            if (grace === 'timeout' && exitCode === undefined) {
                try {
                    child.kill('SIGKILL');
                } catch {
                    // Already gone between the check and the signal.
                }
            }
            await exited.catch(() => undefined);
            await drained;
        };
        const dispose = (): Promise<void> => {
            disposed ??= disposeOnce();
            return disposed;
        };

        // R3: readiness — a 200, an early exit, or the deadline.
        for (;;) {
            if (exitCode !== undefined) {
                await drained;
                throw new DecisionConnectionError(`kev.serve exited (${String(exitCode)}) before ready: ${tail()}`);
            }
            const ready = await probe();
            if (exitCode !== undefined) continue;
            if (timedOut) {
                await dispose();
                throw timeoutError(tail());
            }
            if (ready) break;
            await Promise.race([stopped, new Promise<void>((resolve) => setTimeout(resolve, pollIntervalMs))]);
        }

        return {
            baseURL,
            pid: child.pid,
            reused: false,
            exited,
            output: () => [...ring],
            dispose,
        };
    } finally {
        clearTimeout(timer);
        stopReadiness();
    }
}
