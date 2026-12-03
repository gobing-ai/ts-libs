/**
 * E2E for the Kev server lifecycle (task 0128): a real `NodeProcessExecutor` with a stub `uv`
 * script, plus a `uv`-gated containment case. Both produce a repeatable artifact:
 * `.spur/run/0128-kev-server-e2e.json` records readiness, the output ring size, the pids and
 * whether anything survived dispose.
 */

import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { getProcessEnv, joinPath, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { startKevServer } from '../src';

const FIXTURE = joinPath(import.meta.dir, 'fixtures', 'fake-kev');
/**
 * A probe fetch built on `node:http`, immune to test-suite global patching:
 * `packages/ai-runner/tests/model-health-probe.test.ts` replaces `globalThis.fetch` for the whole
 * bun process and leaves it replaced, so neither a call-time nor an import-time global read can be
 * trusted here.
 */
const realFetch = ((input: string) =>
    new Promise<Response>((resolve, reject) => {
        const req = request(input, { method: 'GET' }, (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })));
        });
        req.on('error', reject);
        req.end();
    })) as unknown as typeof fetch;
/** Per-process ports: a repo-wide parallel run must not collide on fixed ones. */
const BASE_PORT = 18000 + (process.pid % 1000);
const ARTIFACT_DIR = joinPath(import.meta.dir, '..', '..', '..', '.spur', 'run');
const ARTIFACT = joinPath(ARTIFACT_DIR, '0128-kev-server-e2e.json');
const executor = new NodeProcessExecutor();

interface E2ERow {
    case: string;
    ready: boolean;
    pid: number | null;
    outputLines: number;
    pidAliveAfterDispose: boolean | null;
    grandchildAliveAfterDispose: boolean | null;
}

const rows: E2ERow[] = [];
/** Why the opt-in live probe did not run — recorded in the artifact, not on stdout. */
let skipReason: string | undefined;

afterAll(() => {
    const artifact = { suite: 'kev-server-e2e', ...(skipReason === undefined ? {} : { skipReason }), rows };
    mkdirSync(ARTIFACT_DIR, { recursive: true });
    writeFileSync(ARTIFACT, `${JSON.stringify(artifact, null, 2)}\n`);
});

/** Is `pid` still running? `kill -0` through the executor — no platform API in the test. */
async function alive(pid: number): Promise<boolean> {
    const result = await executor.run({ command: 'kill', args: ['-0', String(pid)] });
    return result.exitCode === 0;
}

/** Read the fixture's `pids.txt` (`"<pid> <grandchild-pid>"`). */
function readPids(): { pid: number; grandchild: number } | undefined {
    try {
        const [pid, grandchild] = readFileSync(joinPath(FIXTURE, 'kev', 'pids.txt'), 'utf8')
            .trim()
            .split(' ');
        return pid === undefined || grandchild === undefined
            ? undefined
            : { pid: Number(pid), grandchild: Number(grandchild) };
    } catch {
        return undefined;
    }
}

describe('kev server lifecycle E2E (task 0128)', () => {
    it('stub uv: ready through the real executor, bounded output, pid gone after dispose', async () => {
        const handle = await startKevServer({
            kevDir: FIXTURE,
            uvPath: joinPath(FIXTURE, 'uv'),
            port: BASE_PORT,
            readyTimeoutMs: 15_000,
            pollIntervalMs: 50,
            outputLines: 20,
            fetch: realFetch,
        });

        expect(handle.reused).toBe(false);
        expect(handle.pid).toBeGreaterThan(0);
        // A 1 MB flood through a pipe: the ring stays bounded, so the drain worked.
        const output = handle.output();
        expect(output.length).toBeLessThanOrEqual(20);
        expect(output.length).toBeGreaterThan(0);

        const pid = handle.pid as number;
        await handle.dispose();
        const pidAlive = await alive(pid);
        expect(pidAlive).toBe(false);

        rows.push({
            case: 'stub-uv',
            ready: true,
            pid,
            outputLines: output.length,
            pidAliveAfterDispose: pidAlive,
            grandchildAliveAfterDispose: null,
        });
    }, 60_000);

    it('refuses a checkout without pyproject.toml', async () => {
        const error = await startKevServer({ kevDir: tmpdir(), uvPath: joinPath(FIXTURE, 'uv') }).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).name).toBe('DecisionConfigError');
    });

    // Real uv is not on every host (CI has none). The case logs its skip reason and adds no artifact row.
    it('real uv: readiness then containment of the python tree', async () => {
        const probe = await executor.run({ command: 'uv', args: ['--version'] });
        if (probe.exitCode !== 0) {
            process.stdout.write('skip: uv not on PATH — containment E2E needs a real uv\n');
            return;
        }

        const handle = await startKevServer({
            kevDir: FIXTURE,
            port: BASE_PORT + 1,
            readyTimeoutMs: 60_000,
            fetch: realFetch,
            pollIntervalMs: 100,
            killGraceMs: 5_000,
        });
        const pids = readPids();
        await handle.dispose();

        const pidAlive = pids === undefined ? null : await alive(pids.pid);
        const grandchildAlive = pids === undefined ? null : await alive(pids.grandchild);
        expect(pidAlive).toBe(false);
        expect(grandchildAlive).toBe(false);

        rows.push({
            case: 'real-uv',
            ready: true,
            pid: handle.pid,
            outputLines: handle.output().length,
            pidAliveAfterDispose: pidAlive,
            grandchildAliveAfterDispose: grandchildAlive,
        });
    }, 180_000);
});

describe('kev server live probe (opt-in)', () => {
    it('starts the real server when KEV_LIVE_DIR is set', async () => {
        const kevDir = getProcessEnv().KEV_LIVE_DIR;
        if (kevDir === undefined || kevDir.length === 0) {
            skipReason = 'KEV_LIVE_DIR not set — the live Kev probe is opt-in';
            return;
        }
        const handle = await startKevServer({ kevDir, port: 18313, readyTimeoutMs: 600_000, pollIntervalMs: 250 });
        const response = await realFetch(`${handle.baseURL}/v1/models`);
        expect(response.status).toBe(200);
        await handle.dispose();
        rows.push({
            case: 'live',
            ready: true,
            pid: handle.pid,
            outputLines: handle.output().length,
            pidAliveAfterDispose: null,
            grandchildAliveAfterDispose: null,
        });
    }, 700_000);
});
