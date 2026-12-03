import { describe, expect, it } from 'bun:test';
import type { FileSystem, PipeProcess, ProcessExecutor } from '@gobing-ai/ts-runtime';
import { DecisionConfigError, DecisionConnectionError, type KevServerOptions, startKevServer } from '../../src';

/** A controllable `runStreaming` child: scripted streams, a deferred exit and recorded kills. */
function fakeChild(options: { exitAfterMs?: number; exitCode?: number | null } = {}) {
    let resolveExit!: (code: number | null) => void;
    const exited = new Promise<number | null>((resolve) => {
        resolveExit = resolve;
    });
    const kills: string[] = [];
    const stdout = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new TextEncoder().encode('loading\nsecond line\n'));
            controller.close();
        },
    });
    const child: PipeProcess = {
        pid: 4242,
        stdout,
        stderr: null,
        exited,
        writeStdin: () => undefined,
        endStdin: () => undefined,
        kill: (signal) => {
            kills.push(String(signal));
            if (String(signal) === 'SIGTERM' && options.exitAfterMs !== undefined) {
                setTimeout(() => resolveExit(options.exitCode ?? 0), options.exitAfterMs);
            }
            // A real child dies on SIGKILL; without one the escalation path could never settle.
            if (String(signal) === 'SIGKILL') resolveExit(137);
        },
    };
    return { child, kills, exit: (code: number | null = 0) => resolveExit(code) };
}

/** Records `runStreaming` calls and hands back the scripted child. */
function fakeExecutor(make: () => PipeProcess) {
    const calls: Array<Record<string, unknown>> = [];
    const executor = {
        run: async () => {
            throw new Error('startKevServer must not use run()');
        },
        runStreaming: (options: Record<string, unknown>) => {
            calls.push(options);
            return make();
        },
    } as unknown as ProcessExecutor;
    return { executor, calls };
}

/** Accept any path ending in pyproject.toml; the guard is asserted separately. */
function fakeFileSystem(exists: (path: string) => boolean = () => true): FileSystem {
    return { exists } as unknown as FileSystem;
}

/** A fetch stub that answers the readiness probe from a script. */
function fakeFetch(statuses: Array<number | 'throw'>, calls?: string[]) {
    let index = 0;
    return (async (input: unknown) => {
        calls?.push(String(input));
        const status = statuses[Math.min(index++, statuses.length - 1)] ?? 200;
        if (status === 'throw') throw new TypeError('fetch failed');
        return new Response('{}', { status });
    }) as unknown as typeof fetch;
}

const base = (overrides: Partial<KevServerOptions> = {}): KevServerOptions => ({
    kevDir: '/tmp/kev',
    fileSystem: fakeFileSystem(),
    pollIntervalMs: 1,
    killGraceMs: 5,
    ...overrides,
});

describe('startKevServer (task 0128)', () => {
    it('R2 — spawns uv run --extra serve python -m kev.serve with --run and --fallback', async () => {
        const { child, exit } = fakeChild();
        const { executor, calls } = fakeExecutor(() => child);
        const handle = await startKevServer(
            base({ executor, fetch: fakeFetch(['throw', 200]), env: { FOO: 'bar' }, apiKey: 'k3y' }),
        );

        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({
            command: 'uv',
            args: [
                'run',
                '--extra',
                'serve',
                'python',
                '-m',
                'kev.serve',
                '--run',
                'jaredpalmer/kev-0.8b',
                '--fallback',
                'jaredpalmer/kev-0.8b',
                '--host',
                '127.0.0.1',
                '--port',
                '8008',
            ],
            cwd: '/tmp/kev',
            label: 'kev.serve',
            env: { FOO: 'bar', KEV_API_KEY: 'k3y' },
        });
        expect(handle).toMatchObject({ baseURL: 'http://127.0.0.1:8008', pid: 4242, reused: false });
        exit();
    });

    it('R2 — omits KEV_API_KEY for the placeholder key and honours uvPath/host/port/run', async () => {
        const { child, exit } = fakeChild();
        const { executor, calls } = fakeExecutor(() => child);
        await startKevServer(
            base({
                executor,
                fetch: fakeFetch(['throw', 200]),
                apiKey: 'local',
                uvPath: '/opt/uv',
                host: '0.0.0.0',
                port: 9999,
                run: 'custom-run',
            }),
        );
        expect(calls[0]?.command).toBe('/opt/uv');
        expect(calls[0]?.env).toBeUndefined();
        expect(calls[0]?.args).toContain('custom-run');
        const args = calls[0]?.args as string[];
        expect(args.slice(-4)).toEqual(['--host', '0.0.0.0', '--port', '9999']);
        exit();
    });

    it('R3 — readiness retries rejected and non-200 polls, then resolves on the first 200', async () => {
        const { child, exit } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        const probes: string[] = [];
        const handle = await startKevServer(base({ executor, fetch: fakeFetch(['throw', 503, 200], probes) }));
        // One reuse probe, then a rejected and a 503 readiness poll, then the 200.
        expect(probes).toHaveLength(3);
        expect(probes.every((url) => url === 'http://127.0.0.1:8008/v1/models')).toBe(true);
        expect(handle.pid).toBe(4242);
        exit();
    });

    it('R3 — an early exit rejects with DecisionConnectionError and the output tail', async () => {
        const { child, exit } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        const pending = startKevServer(base({ executor, fetch: fakeFetch(['throw']) }));
        exit(2);
        const error = await pending.then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConnectionError);
        expect((error as Error).message).toContain('kev.serve exited (2) before ready');
        expect((error as Error).message).toContain('second line');
    });

    it('R3 — the deadline disposes (SIGTERM) before rejecting', async () => {
        const { child, kills } = fakeChild({ exitAfterMs: 1 });
        const { executor } = fakeExecutor(() => child);
        const error = await startKevServer(base({ executor, fetch: fakeFetch([503]), readyTimeoutMs: 20 })).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConnectionError);
        expect((error as Error).message).toContain('not ready after 20 ms');
        expect(kills).toEqual(['SIGTERM']);
    });

    it('R5 — a missing kevDir or pyproject.toml is rejected before any probe or spawn', async () => {
        const { executor, calls } = fakeExecutor(() => fakeChild().child);
        const probes: string[] = [];
        for (const kevDir of ['/nope', '']) {
            const error = await startKevServer(
                base({ executor, fileSystem: fakeFileSystem(() => false), fetch: fakeFetch([200], probes), kevDir }),
            ).then(
                () => undefined,
                (e: unknown) => e,
            );
            expect(error).toBeInstanceOf(DecisionConfigError);
            expect((error as DecisionConfigError).variable).toBe('kevDir');
        }
        expect(probes).toHaveLength(0);
        expect(calls).toHaveLength(0);
    });

    it('R3 — a hung reuse probe respects the deadline without spawning', async () => {
        const { executor, calls } = fakeExecutor(() => fakeChild().child);
        let signal: AbortSignal | undefined;
        const pending = startKevServer(
            base({
                executor,
                readyTimeoutMs: 20,
                fetch: ((_input, init) => {
                    signal = init?.signal ?? undefined;
                    return new Promise<Response>(() => undefined);
                }) as typeof fetch,
            }),
        );
        const error = await Promise.race([
            pending.catch((error: unknown) => error),
            new Promise((resolve) => setTimeout(() => resolve(new Error('probe never settled')), 100)),
        ]);
        expect((error as Error).message).toContain('not ready after 20 ms');
        expect(signal?.aborted).toBe(true);
        expect(calls).toHaveLength(0);
    }, 500);

    it('R3 — a hung readiness probe is interrupted by timeout or child exit', async () => {
        for (const earlyExit of [false, true]) {
            const { child, kills, exit } = fakeChild({ exitAfterMs: 1 });
            const { executor } = fakeExecutor(() => child);
            let probes = 0;
            let signal: AbortSignal | undefined;
            const pending = startKevServer(
                base({
                    executor,
                    readyTimeoutMs: earlyExit ? 1000 : 20,
                    fetch: ((_input, init) => {
                        if (++probes === 1) return Promise.resolve(new Response('', { status: 503 }));
                        signal = init?.signal ?? undefined;
                        if (earlyExit) exit(2);
                        return new Promise<Response>(() => undefined);
                    }) as typeof fetch,
                }),
            );
            const error = await Promise.race([
                pending.catch((error: unknown) => error),
                new Promise((resolve) => setTimeout(() => resolve(new Error('probe never settled')), 100)),
            ]);
            expect((error as Error).message).toContain(earlyExit ? 'exited (2) before ready' : 'not ready after 20 ms');
            expect(signal?.aborted).toBe(true);
            expect(kills).toEqual(earlyExit ? [] : ['SIGTERM']);
        }
    }, 500);

    it('R6 — an already-running server is reused without spawning, and dispose is a no-op', async () => {
        const { executor, calls } = fakeExecutor(() => fakeChild().child);
        const handle = await startKevServer(base({ executor, fetch: fakeFetch([200]) }));
        expect(handle).toMatchObject({ reused: true, pid: null });
        expect(calls).toHaveLength(0);
        expect(handle.output()).toEqual([]);
        await handle.dispose();
        expect(calls).toHaveLength(0);
    });

    it('R7 — dispose sends SIGTERM, escalates to SIGKILL after the grace period, and is memoised', async () => {
        const { child, kills } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        const handle = await startKevServer(base({ executor, fetch: fakeFetch(['throw', 200]), killGraceMs: 5 }));

        await Promise.all([handle.dispose(), handle.dispose()]);
        await handle.dispose();
        expect(kills).toEqual(['SIGTERM', 'SIGKILL']);
    });

    it('R7 — dispose is a no-op once the child has exited', async () => {
        const { child, kills, exit } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        const handle = await startKevServer(base({ executor, fetch: fakeFetch(['throw', 200]) }));
        exit(0);
        await new Promise((resolve) => setTimeout(resolve, 1));
        await handle.dispose();
        expect(kills).toEqual([]);
    });

    it('R4 — output is a bounded, oldest-dropped copy of the drained lines', async () => {
        const chunk = `${Array.from({ length: 50 }, (_, i) => `line-${i}`).join('\n')}\n`;
        const stdout = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode(chunk));
                controller.close();
            },
        });
        let resolveExit!: (code: number | null) => void;
        const child: PipeProcess = {
            pid: 7,
            stdout,
            stderr: null,
            exited: new Promise<number | null>((resolve) => {
                resolveExit = resolve;
            }),
            writeStdin: () => undefined,
            endStdin: () => undefined,
            kill: (signal) => {
                if (String(signal) === 'SIGTERM') resolveExit(0);
            },
        };
        const { executor } = fakeExecutor(() => child);
        const handle = await startKevServer(base({ executor, fetch: fakeFetch(['throw', 200]), outputLines: 5 }));
        await new Promise((resolve) => setTimeout(resolve, 5));

        const output = handle.output();
        expect(output).toHaveLength(5);
        expect(output.at(-1)).toBe('line-49');
        // The copy is not the internal buffer.
        output.push('mutated');
        expect(handle.output()).toHaveLength(5);
        resolveExit(0);
    });
});

describe('startKevServer onSpawn (task 0132 R3)', () => {
    it('AC3 — reports the pid once, before readiness resolves', async () => {
        const spawns: Array<{ pid: number }> = [];
        const { child, exit } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        let settled = false;
        const start = startKevServer(
            base({
                executor,
                // Never ready: the start promise must still be pending when onSpawn has run.
                fetch: fakeFetch(['throw']),
                pollIntervalMs: 1,
                readyTimeoutMs: 2_000,
                onSpawn: (spawned) => {
                    spawns.push({ pid: spawned.pid });
                    // The exit promise is the child's own, not an internal chain.
                    void spawned.exited;
                },
            }),
        );
        void start.then(
            () => {
                settled = true;
            },
            () => {
                settled = true;
            },
        );

        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(spawns).toEqual([{ pid: 4242 }]);
        expect(settled).toBe(false);

        exit(0); // let the pending start settle so the test leaves no timer behind
        await start.catch(() => undefined);
    });

    it('AC3 — never calls onSpawn for a reused server', async () => {
        let calls = 0;
        const { executor } = fakeExecutor(() => {
            throw new Error('a reused server must not spawn');
        });
        const handle = await startKevServer(
            base({
                executor,
                fetch: fakeFetch([200]),
                onSpawn: () => {
                    calls += 1;
                },
            }),
        );
        expect(handle.reused).toBe(true);
        expect(calls).toBe(0);
    });

    it('AC3 — an onSpawn that throws does not reject startup', async () => {
        const { child } = fakeChild();
        const { executor } = fakeExecutor(() => child);
        const handle = await startKevServer(
            base({
                executor,
                fetch: fakeFetch(['throw', 200]),
                onSpawn: () => {
                    throw new Error('consumer bug');
                },
            }),
        );
        expect(handle.pid).toBe(4242);
        expect(handle.reused).toBe(false);
        await handle.dispose();
    });
});
