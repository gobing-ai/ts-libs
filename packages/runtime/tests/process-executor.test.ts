import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeEnvVar, setEnvVar } from '@gobing-ai/ts-utils';
import {
    BunPipeProcessSpawner,
    BunSyncProcessExecutor,
    NodeProcessExecutor,
    NodeSyncProcessExecutor,
    type ProcessEventDetail,
    type ProcessEventSink,
    type TracerPort,
} from '../src/process-executor';

function recordEvents(): { events: Array<{ event: string; detail: ProcessEventDetail }>; sink: ProcessEventSink } {
    const events: Array<{ event: string; detail: ProcessEventDetail }> = [];
    return {
        events,
        sink: {
            emit: (event, detail) => {
                events.push({ event, detail });
            },
        },
    };
}

/** Drain a pipe process stdout stream into a UTF-8 string (empty when the stream is absent). */
async function readStreamText(stream: ReadableStream<Uint8Array> | null): Promise<string> {
    if (stream === null) return '';
    let text = '';
    const reader = stream.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
    }
    return text;
}

function recordTracer(): { spans: string[]; tracer: TracerPort } {
    const spans: string[] = [];
    return {
        spans,
        tracer: {
            traceAsync: async (name, fn) => {
                spans.push(name);
                return await fn({ name });
            },
        },
    };
}

describe('NodeProcessExecutor', () => {
    test('runs a command and captures stdout', async () => {
        const result = await new NodeProcessExecutor().run({ command: 'echo', args: ['hello'] });

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('hello');
        expect(result.stderr).toBe('');
        expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    test('captures stderr and custom environment', async () => {
        const result = await new NodeProcessExecutor().run({
            command: 'sh',
            args: ['-c', 'echo value && echo err >&2'],
        });

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('value');
        expect(result.stderr).toContain('err');
    });

    test('AC16: split multi-byte UTF-8 output decodes intact across chunks (task 0086 R13)', async () => {
        const output: string[] = [];
        const result = await new NodeProcessExecutor().run({
            command: 'bun',
            args: [
                '-e',
                'process.stdout.write(Buffer.from([0xc3])); setTimeout(() => process.stdout.write(Buffer.from([0xa9])), 80)',
            ],
            onOutput: ({ chunk }) => output.push(chunk),
        });

        await Bun.sleep(10); // first lone 0xc3 byte must already be observable pre-exit
        const joined = output.join('');
        expect(joined).not.toContain('\uFFFD'); // no replacement char at the split
        expect(result.stdout).toBe('\u00e9');
        expect(joined).toContain('\u00e9'); // decoder flush reassembles the code point
    });

    test('observes incremental stdout and stderr while retaining the buffered result', async () => {
        const output: Array<{ stream: string; chunk: string }> = [];
        const pending = new NodeProcessExecutor().run({
            command: 'sh',
            args: ['-c', 'printf first; sleep 0.05; printf second; printf problem >&2'],
            onOutput: ({ stream, chunk }) => output.push({ stream, chunk }),
        });

        await Bun.sleep(20);
        expect(output.map((entry) => entry.chunk).join('')).toContain('first');

        const result = await pending;
        expect(result.stdout).toBe('firstsecond');
        expect(result.stderr).toBe('problem');
        expect(
            output
                .filter((entry) => entry.stream === 'stdout')
                .map((entry) => entry.chunk)
                .join(''),
        ).toBe('firstsecond');
        expect(
            output
                .filter((entry) => entry.stream === 'stderr')
                .map((entry) => entry.chunk)
                .join(''),
        ).toBe('problem');
    });

    test('pipe policy streams live chunks without TTY inherit (0447 R6/R5)', async () => {
        // `{ mode: 'pipe' }` must deliver mid-run onOutput chunks (not only at
        // exit), inherit no TTY on stdout, and keep stdin non-interactive —
        // the non-interactive live-output contract for pipeline agent runs.
        const output: Array<{ stream: string; chunk: string }> = [];
        const pending = new NodeProcessExecutor({ output: { mode: 'pipe' } }).run({
            command: 'sh',
            args: [
                '-c',
                'printf first; sleep 0.08; printf second; echo err >&2; [ -t 1 ] && echo stdout-tty || echo stdout-no-tty; [ -t 0 ] && echo stdin-tty || echo stdin-notty',
            ],
            onOutput: ({ stream, chunk }) => output.push({ stream, chunk }),
        });

        await Bun.sleep(20);
        // Deterministic time control can't work here: the child is a separate
        // OS process whose mid-run output must be observed before it exits.
        // Real delay is required to prove live (pre-exit) streaming.
        // at least one chunk observed before the child exits (live streaming)
        expect(output.some((entry) => entry.chunk.includes('first'))).toBe(true);

        const result = await pending;
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('firstsecond');
        expect(result.stdout).toContain('stdout-no-tty');
        expect(result.stdout).toContain('stdin-notty');
        expect(result.stdout).not.toContain('stdout-tty');
        expect(result.stdout).not.toContain('stdin-tty');
        expect(result.stderr).toContain('err');
        expect(output.map((entry) => entry.chunk).join('')).toContain('firstsecond');
    });

    test('pipe policy is distinct from buffered all:true (0447 R6)', async () => {
        // A buffered run must not claim the pipe policy; the mode flag alone
        // selects pipe without requiring TTY. Buffered stays end-buffered.
        const buffered = await new NodeProcessExecutor().run({
            command: 'echo',
            args: ['buffered'],
        });
        expect(buffered.stdout).toBe('buffered');
        // Pipe policy is honored regardless of parent TTY state.
        const piped = await new NodeProcessExecutor({ output: { mode: 'pipe' } }).run({
            command: 'echo',
            args: ['piped'],
        });
        expect(piped.stdout).toBe('piped');
    });

    test('returns non-zero exit results unless rejectOnError is true', async () => {
        const result = await new NodeProcessExecutor().run({ command: 'sh', args: ['-c', 'exit 2'] });
        expect(result.exitCode).toBe(2);

        await expect(
            new NodeProcessExecutor().run({ command: 'sh', args: ['-c', 'exit 3'], rejectOnError: true }),
        ).rejects.toThrow();
    });

    test('accepts cwd option', async () => {
        const result = await new NodeProcessExecutor().run({
            command: 'pwd',
            cwd: '/',
        });

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe('/');
    });

    test('runStreaming spawns a pipe process and writes stdin', async () => {
        const proc = new NodeProcessExecutor().runStreaming({
            command: 'cat',
        });

        proc.writeStdin('hello\n');
        proc.endStdin();

        const exitCode = await proc.exited;
        expect(exitCode).toBe(0);
    });

    test('emits process events and opens a span for successful buffered runs', async () => {
        const { events, sink } = recordEvents();
        const { spans, tracer } = recordTracer();
        const result = await new NodeProcessExecutor({ events: sink, tracer }).run({
            command: 'echo',
            args: ['observed'],
            label: 'test.echo',
        });

        expect(result.exitCode).toBe(0);
        expect(spans).toEqual(['process.run']);
        expect(events.map((entry) => entry.event)).toEqual(['process.started', 'process.exited']);
        expect(events[0]?.detail).toMatchObject({
            command: 'echo',
            args: ['observed'],
            exitCode: null,
            reason: 'exit',
            label: 'test.echo',
        });
        expect(events[1]?.detail).toMatchObject({
            command: 'echo',
            args: ['observed'],
            exitCode: 0,
            reason: 'exit',
            label: 'test.echo',
        });
        expect(events[1]?.detail.durationMs).toBeGreaterThanOrEqual(0);
    });

    test('emits exit reason for non-zero buffered runs', async () => {
        const { events, sink } = recordEvents();
        const result = await new NodeProcessExecutor({ events: sink }).run({
            command: 'sh',
            args: ['-c', 'exit 2'],
        });

        expect(result.exitCode).toBe(2);
        expect(events.at(-1)?.detail).toMatchObject({ exitCode: 2, reason: 'exit' });
    });

    test('emits timeout reason for timed-out buffered runs', async () => {
        const { events, sink } = recordEvents();
        const result = await new NodeProcessExecutor({ events: sink }).run({
            command: 'sh',
            args: ['-c', 'sleep 1'],
            timeout: 10,
        });

        expect(result.exitCode).toBeNull();
        expect(events.at(-1)?.detail.reason).toBe('timeout');
    });

    test('emits signal reason for signaled buffered runs', async () => {
        const { events, sink } = recordEvents();
        const result = await new NodeProcessExecutor({ events: sink }).run({
            command: 'sh',
            args: ['-c', 'kill -TERM $$'],
        });

        expect(result.exitCode).toBeNull();
        expect(result.signal).toBeDefined();
        expect(events.at(-1)?.detail.reason).toBe('signal');
        expect(events.at(-1)?.detail.signal).toBeDefined();
    });

    test('abort terminates the buffered child process group without waiting for descendants', async () => {
        const controller = new AbortController();
        const startedAt = Date.now();
        setTimeout(() => controller.abort(), 20);

        const result = await new NodeProcessExecutor().run({
            command: 'sh',
            args: ['-c', 'sleep 5'],
            signal: controller.signal,
        });

        expect(result.exitCode).toBeNull();
        expect(result.signal).toBeDefined();
        expect(Date.now() - startedAt).toBeLessThan(1000);
    });

    test('emits error reason before rejectOnError rethrows command errors', async () => {
        const { events, sink } = recordEvents();

        await expect(
            new NodeProcessExecutor({ events: sink }).run({
                command: 'definitely-missing-command-for-process-executor-test',
                rejectOnError: true,
            }),
        ).rejects.toThrow();
        expect(events.at(-1)?.detail).toMatchObject({
            command: 'definitely-missing-command-for-process-executor-test',
            exitCode: null,
            reason: 'error',
        });
        expect(events.at(-1)?.detail.error).toBeDefined();
    });

    test('a partial env extends rather than replaces the parent environment (extendEnv merge — task 0056 R2)', async () => {
        // execa defaults extendEnv:true, so a partial env merges with the parent environment.
        // This is load-bearing: a regression to extendEnv:false would strip PATH, HOME,
        // and every provider credential from agent subprocesses. Use a process-local
        // sentinel so the assertion is environment-independent (PATH/HOME vary by host
        // and Bun injects a minimal PATH even under extendEnv:false, so PATH is an
        // unreliable merge signal — HOME/sentinel are not).
        const sentinel = `RUNTIME_MERGE_SENTINEL_${Date.now()}`;
        setEnvVar(sentinel, 'parent-survives');
        try {
            const result = await new NodeProcessExecutor().run({
                command: 'sh',
                args: ['-c', `echo "SENTINEL=${'$'}${sentinel}"; echo "FORWARDED=${'$'}{SPUR_RUN_ID}"`],
                env: { SPUR_RUN_ID: 'run-merge-1' },
            });

            expect(result.exitCode).toBe(0);
            // Parent variable survives (merge, not replace).
            expect(result.stdout).toContain(`SENTINEL=parent-survives`);
            // Forwarded variable reaches the child.
            expect(result.stdout).toContain('FORWARDED=run-merge-1');
        } finally {
            removeEnvVar(sentinel);
        }
    });
    test('runStreaming merges a partial env with the parent environment (envMode merge — task 0060 R5)', async () => {
        // runStreaming used to hand env straight to Bun.spawn, which REPLACES the parent
        // environment — stripping PATH/HOME/provider credentials from agent subprocesses.
        // The unified contract now merges by default, exactly like run() (task 0056).
        const sentinel = `RUNTIME_MERGE_SENTINEL_${Date.now()}`;
        setEnvVar(sentinel, 'parent-survives');
        try {
            const proc = new NodeProcessExecutor().runStreaming({
                command: 'sh',
                args: ['-c', `echo "SENTINEL=${'$'}${sentinel}"; echo "FORWARDED=${'$'}{SPUR_RUN_ID}"`],
                env: { SPUR_RUN_ID: 'run-stream-merge-1' },
            });
            const stdout = await readStreamText(proc.stdout);

            expect(await proc.exited).toBe(0);
            // Parent variable survives (merge, not replace).
            expect(stdout).toContain('SENTINEL=parent-survives');
            // Forwarded variable reaches the child.
            expect(stdout).toContain('FORWARDED=run-stream-merge-1');
        } finally {
            removeEnvVar(sentinel);
        }
    });
    test('runStreaming envMode replace drops the parent environment (task 0060 R5)', async () => {
        const sentinel = `RUNTIME_REPLACE_SENTINEL_${Date.now()}`;
        setEnvVar(sentinel, 'parent-survives');
        try {
            const proc = new NodeProcessExecutor().runStreaming({
                command: 'sh',
                args: ['-c', `echo "SENTINEL=${'$'}${sentinel}"; echo "MINIMAL=${'$'}{SPUR_RUN_ID}"`],
                env: { SPUR_RUN_ID: 'run-stream-replace-1' },
                envMode: 'replace',
            });
            const stdout = await readStreamText(proc.stdout);

            expect(await proc.exited).toBe(0);
            expect(stdout).not.toContain('SENTINEL=parent-survives');
            expect(stdout).toContain('MINIMAL=run-stream-replace-1');
        } finally {
            removeEnvVar(sentinel);
        }
    });
    test('run envMode replace drops the parent environment', async () => {
        // Echo only the sentinel: dumping the child env would print real credentials on failure.
        const sentinel = `RUNTIME_REPLACE_SENTINEL_${Date.now()}`;
        setEnvVar(sentinel, 'parent-survives');
        try {
            const result = await new NodeProcessExecutor().run({
                command: '/bin/sh',
                args: ['-c', `echo "SENTINEL=${'$'}${sentinel}"; echo "MINIMAL=${'$'}{SPUR_RUN_ID}"`],
                env: { SPUR_RUN_ID: 'run-replace-1' },
                envMode: 'replace',
            });

            expect(result.exitCode).toBe(0);
            expect(result.stdout).toBe('SENTINEL=\nMINIMAL=run-replace-1');
        } finally {
            removeEnvVar(sentinel);
        }
    });
    test('envMode replace without env never falls back to the parent environment', async () => {
        const sentinel = `RUNTIME_REPLACE_SENTINEL_${Date.now()}`;
        setEnvVar(sentinel, 'parent-survives');
        try {
            const executor = new NodeProcessExecutor();
            const options = {
                command: '/bin/sh',
                args: ['-c', `echo "SENTINEL=${'$'}${sentinel}"`],
                envMode: 'replace' as const,
            };
            const result = await executor.run(options);
            const proc = executor.runStreaming(options);
            const stdout = await readStreamText(proc.stdout);

            expect(result.exitCode).toBe(0);
            expect(await proc.exited).toBe(0);
            expect(result.stdout).toBe('SENTINEL=');
            expect(stdout.trim()).toBe('SENTINEL=');
        } finally {
            removeEnvVar(sentinel);
        }
    });
    test('runStreaming emits process events and opens a spawn span', async () => {
        const { events, sink } = recordEvents();
        const { spans, tracer } = recordTracer();
        const proc = new NodeProcessExecutor({ events: sink, tracer }).runStreaming({ command: 'cat' });

        expect(proc.pid).toBeGreaterThan(0);
        expect(proc.stdout).toBeInstanceOf(ReadableStream);
        expect(proc.stderr).toBeInstanceOf(ReadableStream);
        proc.writeStdin('hello\n');
        proc.endStdin();

        await expect(proc.exited).resolves.toBe(0);
        expect(spans).toEqual([]); // task 0086 R14: no empty lifetime span
        expect(events.map((entry) => entry.event)).toEqual(['process.started', 'process.exited']);
        expect(events.at(-1)?.detail).toMatchObject({ command: 'cat', exitCode: 0, reason: 'exit' });
    });

    test('runStreaming works when tracer defers callback execution', async () => {
        const tracer: TracerPort = {
            traceAsync: async (_name, fn) => {
                await Promise.resolve();
                return await fn({});
            },
        };

        const proc = new NodeProcessExecutor({ tracer }).runStreaming({ command: 'cat' });
        proc.endStdin();

        await expect(proc.exited).resolves.toBe(0);
    });

    test('runStreaming records signal details when killed through the observed handle', async () => {
        const { events, sink } = recordEvents();
        const proc = new NodeProcessExecutor({ events: sink }).runStreaming({ command: 'sleep', args: ['1'] });

        proc.kill('SIGTERM');

        await proc.exited;
        expect(events.at(-1)?.detail).toMatchObject({ command: 'sleep', reason: 'signal', signal: 'SIGTERM' });
    });

    test('runStreaming emits a terminal exited event when spawn fails', () => {
        const { events, sink } = recordEvents();
        const exec = new NodeProcessExecutor({ events: sink });

        expect(() => exec.runStreaming({ command: 'definitely-not-a-real-binary-xyz' })).toThrow();
        expect(events.map((entry) => entry.event)).toEqual(['process.started', 'process.exited']);
        expect(events.at(-1)?.detail).toMatchObject({ reason: 'error', exitCode: null });
        expect(events.at(-1)?.detail.error).toBeDefined();
    });

    test('observability ports are no-op when unset', async () => {
        const exec = new NodeProcessExecutor();
        await expect(exec.run({ command: 'echo', args: ['noop'] })).resolves.toMatchObject({ exitCode: 0 });
        const proc = exec.runStreaming({ command: 'cat' });
        proc.endStdin();
        await expect(proc.exited).resolves.toBe(0);
    });

    test('deprecated sync executor remains backward compatible', () => {
        const result = new BunSyncProcessExecutor().runSync({ command: 'echo', args: ['sync'] });

        expect(result).toMatchObject({ command: 'echo', args: ['sync'], exitCode: 0, stdout: 'sync' });
    });

    test('deprecated pipe process spawner remains backward compatible', async () => {
        const proc = new BunPipeProcessSpawner().spawn({ command: 'cat' });

        proc.writeStdin('spawned\n');
        proc.endStdin();

        await expect(proc.exited).resolves.toBe(0);
    });
});

// ── Deadline and process-group containment (A21 / task 0810 R1) ──────────

describe('deadline and process-group containment (0810 R1)', () => {
    const isUnix = process.platform !== 'win32';
    /** Descendant that ignores SIGTERM, forcing the SIGTERM→SIGKILL escalation. */
    const TERM_RESISTANT = 'sh -c \'trap "" TERM; sleep 30\'';
    const spawnedPids: number[] = [];
    const trackSpawn = (): ((pid: number) => void) => (pid) => {
        spawnedPids.push(pid);
    };

    afterAll(() => {
        // Insurance against a failing assertion leaving containment stragglers behind.
        for (const pid of spawnedPids.splice(0)) {
            try {
                process.kill(-pid, 'SIGKILL');
            } catch {
                // group already gone
            }
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // process already gone
            }
        }
    });

    /** Fails unless the owned group around `pid` is fully reaped within `budgetMs`. */
    async function expectGroupGone(pid: number, budgetMs = 2000): Promise<void> {
        const giveUpAt = Date.now() + budgetMs;
        while (Date.now() < giveUpAt) {
            try {
                process.kill(-pid, 0);
            } catch {
                return;
            }
            await new Promise<void>((resolve) => setTimeout(resolve, 25));
        }
        throw new Error(`expected process group -${pid} to be reaped within ${budgetMs}ms`);
    }

    test.skipIf(!isUnix)(
        'deadline expiry escalates past a TERM-resistant descendant retaining pipes after leader exit (0810 R1)',
        async () => {
            const { events, sink } = recordEvents();
            const startedAt = Date.now();
            // Leader exits immediately; the TERM-resistant descendant inherits the output
            // pipes, so pre-0810 behavior hangs run() forever past the deadline.
            const result = await new NodeProcessExecutor({ events: sink }).run({
                command: 'sh',
                args: ['-c', `${TERM_RESISTANT} & exit 0`],
                timeout: 100,
                killGraceMs: 50,
                onSpawn: trackSpawn(),
            });

            expect(result.outcome).toBe('timeout');
            // The leader itself exited 0 before the deadline fired; the executor-owned
            // timeout is conveyed by `outcome`, not by the leader's exit code.
            expect(result.exitCode).toBe(0);
            expect(events.at(-1)?.detail.reason).toBe('timeout');
            expect(Date.now() - startedAt).toBeLessThan(5000);
        },
    );

    test.skipIf(!isUnix)(
        'external abort escalates with SIGTERM-to-SIGKILL grace and reports cancelled (0810 R1)',
        async () => {
            const { events, sink } = recordEvents();
            const controller = new AbortController();
            setTimeout(() => controller.abort(), 20);
            const startedAt = Date.now();
            const result = await new NodeProcessExecutor({ events: sink }).run({
                command: 'sh',
                args: ['-c', `${TERM_RESISTANT} & wait`],
                signal: controller.signal,
                killGraceMs: 50,
                onSpawn: trackSpawn(),
            });

            expect(result.outcome).toBe('cancelled');
            expect(result.exitCode).toBeNull();
            expect(events.at(-1)?.detail.reason).toBe('cancelled');
            expect(Date.now() - startedAt).toBeLessThan(5000);
        },
    );

    test.skipIf(!isUnix)(
        'explicit null timeout overrides a finite default while abort stays effective (0810 R1)',
        async () => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(), 150);
            const result = await new NodeProcessExecutor({ defaultTimeout: 80 }).run({
                command: 'sh',
                args: ['-c', 'sleep 30'],
                timeout: null,
                signal: controller.signal,
                killGraceMs: 50,
                onSpawn: trackSpawn(),
            });

            // Null must not inherit the 80 ms default: the run ends cancelled, not timed out.
            expect(result.outcome).toBe('cancelled');
        },
    );

    test.skipIf(!isUnix)(
        'omitted timeout inherits the configured default and contains the group (0810 R1)',
        async () => {
            const result = await new NodeProcessExecutor({ defaultTimeout: 80 }).run({
                command: 'sh',
                args: ['-c', 'sleep 30'],
                onSpawn: trackSpawn(),
            });

            expect(result.outcome).toBe('timeout');
            expect(result.exitCode).toBeNull();
        },
    );

    test.skipIf(!isUnix)(
        'natural leader exit reaps a TERM-resistant straggler without pipes before completing (0810 R1)',
        async () => {
            let pid: number | undefined;
            const startedAt = Date.now();
            const result = await new NodeProcessExecutor().run({
                command: 'sh',
                args: ['-c', `${TERM_RESISTANT} >/dev/null 2>&1 & exit 0`],
                timeout: 3000,
                killGraceMs: 50,
                onSpawn: (spawned) => {
                    pid = spawned;
                    trackSpawn()(spawned);
                },
            });

            expect(result.outcome).toBe('exit');
            expect(Date.now() - startedAt).toBeLessThan(2000);
            expect(pid).toBeDefined();
            await expectGroupGone(pid as number);
        },
    );

    test.skipIf(!isUnix)(
        'completion reaps a straggler holding a SQLite write transaction and permits lock reacquisition (0810 R1)',
        async () => {
            const dir = mkdtempSync(join(tmpdir(), 'ts-runtime-0810-'));
            try {
                const dbPath = join(dir, 'lock.sqlite');
                const readyPath = join(dir, 'locked.ready');
                const holder =
                    "const {Database} = require('bun:sqlite');const fs = require('node:fs');" +
                    'process.on("SIGTERM", () => {});' +
                    `const db = new Database(${JSON.stringify(dbPath)});` +
                    "db.exec('CREATE TABLE IF NOT EXISTS lock_probe(x INTEGER)');" +
                    "db.exec('BEGIN EXCLUSIVE');" +
                    "db.exec('INSERT INTO lock_probe VALUES (1)');" +
                    `fs.writeFileSync(${JSON.stringify(readyPath)}, '1');` +
                    'setInterval(() => {}, 1000);';
                // Leader exits only after the holder confirms its exclusive write lock, then
                // the executor must still reap the TERM-resistant holder before completion.
                const wrapper =
                    `${JSON.stringify(process.execPath)} -e ${JSON.stringify(holder)} >/dev/null 2>&1 & ` +
                    `while [ ! -f ${JSON.stringify(readyPath)} ]; do sleep 0.02; done; exit 0`;
                const startedAt = Date.now();
                const result = await new NodeProcessExecutor().run({
                    command: 'sh',
                    args: ['-c', wrapper],
                    timeout: 5000,
                    killGraceMs: 50,
                    onSpawn: trackSpawn(),
                });

                expect(result.outcome).toBe('exit');
                expect(Date.now() - startedAt).toBeLessThan(5000);

                const reacquireStartedAt = Date.now();
                const probe = new Database(dbPath);
                probe.exec('INSERT INTO lock_probe VALUES (2)');
                const rows = probe.query('SELECT COUNT(*) AS n FROM lock_probe').get() as { n: number };
                probe.close();
                expect(Date.now() - reacquireStartedAt).toBeLessThan(2000);
                // The holder's uncommitted transaction rolled back; only the probe's row remains.
                expect(rows.n).toBe(1);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        },
    );

    test('explicit unlimited runs without a deadline and completes normally (0810 R1)', async () => {
        const result = await new NodeProcessExecutor().run({
            command: 'sh',
            args: ['-c', 'echo done'],
            timeout: null,
        });

        expect(result.outcome).toBe('exit');
        expect(result.exitCode).toBe(0);
    });

    test.skipIf(!isUnix)('a supplied abort signal keeps normal completion classified as exit (0810 R1)', async () => {
        const { events, sink } = recordEvents();
        const result = await new NodeProcessExecutor({ events: sink }).run({
            command: 'sh',
            args: ['-c', 'sleep 0.2; echo done'],
            timeout: null,
            signal: new AbortController().signal,
            onSpawn: trackSpawn(),
        });

        expect(result.outcome).toBe('exit');
        expect(result.exitCode).toBe(0);
        expect(events.at(-1)?.detail.reason).toBe('exit');
    });

    test('rejects invalid deadline and grace values before spawn (0810 R1)', async () => {
        const executor = new NodeProcessExecutor();
        const invalidTimeouts = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648];
        for (const timeout of invalidTimeouts) {
            // No spawn happens: `sleep 30` must never start for a rejected configuration.
            await expect(executor.run({ command: 'sleep', args: ['30'], timeout })).rejects.toThrow(
                /Process timeout must be/,
            );
        }
        await expect(executor.run({ command: 'sleep', args: ['30'], timeout: 1000, killGraceMs: -1 })).rejects.toThrow(
            /Process killGraceMs must be/,
        );
        await expect(
            executor.run({ command: 'sleep', args: ['30'], timeout: 1000, killGraceMs: Number.NaN }),
        ).rejects.toThrow(/Process killGraceMs must be/);
        await expect(
            new NodeProcessExecutor({ defaultTimeout: 0 }).run({ command: 'echo', args: ['hi'] }),
        ).rejects.toThrow(/Process timeout must be/);
    });
});

describe('NodeSyncProcessExecutor (task 0087 R7)', () => {
    test('runSync returns stdout and exit code', () => {
        const executor = new NodeSyncProcessExecutor();
        const result = executor.runSync({ command: 'printf', args: ['hello'] });
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe('hello');
    });

    test('runSync honors rejectOnError', () => {
        const executor = new NodeSyncProcessExecutor();
        expect(() => executor.runSync({ command: 'false', rejectOnError: true })).toThrow(/exit code 1/);
        expect(executor.runSync({ command: 'false', rejectOnError: false }).exitCode).toBe(1);
    });

    test('missing binary maps to a non-zero exit instead of throwing', () => {
        const executor = new NodeSyncProcessExecutor();
        const result = executor.runSync({ command: 'definitely-not-a-real-binary-0087', rejectOnError: false });
        expect(result.exitCode).not.toBe(0);
    });
});
