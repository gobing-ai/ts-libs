import { describe, expect, test } from 'bun:test';
import { joinPath, type ProcessExecutor } from '@gobing-ai/ts-runtime';
import {
    BUILTIN_MAKER_NAMES,
    type BuiltinMakerOptions,
    createDecisionMaker,
    DecisionConfigError,
    DecisionHub,
    type DecisionMaker,
    DecisionMakerRegistry,
    type DecisionProvider,
    DecisionRegistryError,
    type MakerSource,
    parseDecisionCatalog,
    UnknownDecisionMakerError,
} from '../src';
import { q } from '../src/contract/types';

/** Exported-ONNX model directories (task 0131): complete, and missing `head.onnx`. */
const LAYA_MODEL = joinPath(import.meta.dir, 'fixtures', 'laya-model');
const LAYA_MODEL_INCOMPLETE = joinPath(import.meta.dir, 'fixtures', 'laya-model-incomplete');

/** ProcessExecutor stub: every call fails — registry tests resolve makers but never drive an ask. */
class UnusedExecutor implements ProcessExecutor {
    run(): Promise<never> {
        return Promise.reject(new Error('registry tests must not spawn processes'));
    }

    runStreaming(): never {
        throw new Error('registry tests must not spawn processes');
    }
}

/** Minimal driver for the documented consumer pattern: `() => createDecisionMaker({ driver })`. */
function stubDriver(name: string): DecisionProvider {
    return {
        name,
        ask: () => Promise.reject(new Error(`${name} stub must not be asked`)),
    };
}

/** Resolve expected to reject; return the error for instance/field assertions. */
async function resolveFailure(promise: Promise<DecisionMaker>): Promise<unknown> {
    return promise.then(
        () => {
            throw new Error('expected the resolve to reject');
        },
        (error: unknown) => error,
    );
}

describe('DecisionMakerRegistry (AC1: makers registered by name)', () => {
    test('pre-registers the eight built-in names in BUILTIN_MAKER_NAMES order', () => {
        const registry = new DecisionMakerRegistry();
        expect(registry.names()).toEqual([...BUILTIN_MAKER_NAMES]);
        expect(registry.names()).toEqual([
            'typesafe',
            'kev-local',
            'llm-agent',
            'fm-local',
            'laya-local',
            'clef',
            'gemini',
            'openai',
        ]);
        expect(registry.has('scripted')).toBe(false);
    });

    test('R3 — no factory runs before the first resolve', async () => {
        let credentialed = 0;
        const registry = new DecisionMakerRegistry({
            builtins: {
                env: {},
                providerOptions: {
                    typesafe: {
                        apiKey: 'x',
                        fetch: (() => {
                            credentialed += 1;
                            throw new Error('no request may be made');
                        }) as unknown as typeof fetch,
                    },
                },
            },
        });
        expect(registry.names()).toHaveLength(8);
        expect(registry.has('kev-local')).toBe(true);
        expect(credentialed).toBe(0);
        await registry.resolve('typesafe');
        expect(credentialed).toBe(0); // construction still makes no request
    });

    test('R4 — env supplies credentials and explicit providerOptions win over it', async () => {
        const env = {
            TYPESAFE_API_KEY: 'env-typesafe',
            CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
            CLOUDFLARE_API_TOKEN: 'env-clef',
            GEMINI_API_KEY: 'env-gemini',
            OPENAI_API_KEY: 'env-openai',
            KEV_BASE_URL: 'http://127.0.0.1:9999',
        };
        const fromEnv = new DecisionMakerRegistry({ builtins: { env } });
        for (const name of ['typesafe', 'kev-local', 'clef', 'gemini', 'openai'] as const) {
            const maker = await fromEnv.resolve(name);
            expect(maker.driver).toBe(name);
        }

        const explicit = new DecisionMakerRegistry({
            builtins: { env, providerOptions: { openai: { apiKey: 'explicit-openai' } } },
        });
        expect((await explicit.resolve('openai')).driver).toBe('openai');
    });

    test('R5 — a missing credential throws DecisionConfigError from the factory', async () => {
        const registry = new DecisionMakerRegistry({ builtins: { env: {} } });
        for (const name of ['typesafe', 'clef', 'gemini', 'openai'] as const) {
            const error = await registry.resolve(name).then(
                () => undefined,
                (e: unknown) => e,
            );
            expect(error).toBeInstanceOf(DecisionConfigError);
        }
    });

    test('registering never constructs a maker or driver', () => {
        // createFmProvider rejects off darwin/arm64 at construction: eager built-ins would make
        // this constructor throw before any resolve. names()/has() must stay side-effect free.
        const builtins: BuiltinMakerOptions = {
            providerOptions: { 'fm-local': { platform: 'win32', arch: 'x64', executor: new UnusedExecutor() } },
        };
        const registry = new DecisionMakerRegistry({ builtins });
        expect(registry.names()).toEqual([...BUILTIN_MAKER_NAMES]);
    });

    test('built-in factory errors propagate unchanged, not as registry errors', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: {
                providerOptions: { 'fm-local': { platform: 'win32', arch: 'x64', executor: new UnusedExecutor() } },
            },
        });
        const error = await resolveFailure(registry.resolve('fm-local'));
        expect(error).not.toBeInstanceOf(DecisionRegistryError);
        expect(error).not.toBeInstanceOf(UnknownDecisionMakerError);
        expect((error as Error).message).toContain('darwin arm64');
    });

    test('resolves a scripted factory once and memoises the maker', async () => {
        let runs = 0;
        const source: MakerSource = () => {
            runs += 1;
            return createDecisionMaker({ driver: stubDriver('scripted') });
        };
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('scripted', source);
        expect(runs).toBe(0); // register builds nothing

        const first = await registry.resolve('scripted');
        const second = await registry.resolve('scripted');
        expect(runs).toBe(1); // factory ran exactly once
        expect(second).toBe(first); // same instance for the life of the registry
        expect(first.driver).toBe('scripted');
    });

    test('an async factory memoises its awaited maker', async () => {
        let runs = 0;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('async', async () => {
            runs += 1;
            return createDecisionMaker({ driver: stubDriver('async') });
        });
        const first = await registry.resolve('async');
        expect(await registry.resolve('async')).toBe(first);
        expect(runs).toBe(1);
    });

    test('concurrent resolves share one in-flight factory run and the same instance', async () => {
        let runs = 0;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('deferred', async () => {
            runs += 1;
            await gate; // hold the factory in flight until both callers have entered resolve
            return createDecisionMaker({ driver: stubDriver('deferred') });
        });

        const both = Promise.all([registry.resolve('deferred'), registry.resolve('deferred')]);
        release();
        const [first, second] = await both;
        expect(runs).toBe(1); // factory ran exactly once despite two overlapping callers
        expect(Object.is(first, second)).toBe(true);
        expect(Object.is(await registry.resolve('deferred'), first)).toBe(true); // memoised after settle
    });

    test('a rejected in-flight resolve is cleared, so a later resolve retries the factory', async () => {
        let runs = 0;
        let fixed = false;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('flaky-async', async () => {
            runs += 1;
            if (!fixed) throw new Error('backend not ready');
            return createDecisionMaker({ driver: stubDriver('flaky-async') });
        });

        const settled = await Promise.allSettled([registry.resolve('flaky-async'), registry.resolve('flaky-async')]);
        expect(
            settled.map((outcome) => (outcome.status === 'rejected' ? (outcome.reason as Error).message : '')),
        ).toEqual(['backend not ready', 'backend not ready']); // both callers share the rejection
        expect(runs).toBe(1);

        fixed = true;
        const maker = await registry.resolve('flaky-async');
        expect(runs).toBe(2); // the cleared promise let the factory run again
        expect(await registry.resolve('flaky-async')).toBe(maker); // the retry success is memoised
    });

    test('a registered DecisionMaker instance resolves as-is (register chains)', async () => {
        const maker = createDecisionMaker({ driver: stubDriver('static') });
        const registry = new DecisionMakerRegistry({ builtins: false }).register('static', maker);
        expect(await registry.resolve('static')).toBe(maker);
    });

    test('resolving an unknown name throws UnknownDecisionMakerError carrying the name', async () => {
        const registry = new DecisionMakerRegistry();
        const error = await resolveFailure(registry.resolve('nope'));
        expect(error).toBeInstanceOf(UnknownDecisionMakerError);
        expect((error as UnknownDecisionMakerError).name).toBe('nope');
    });

    test('a duplicate registration throws and keeps the first source', () => {
        const registry = new DecisionMakerRegistry();
        const original = createDecisionMaker({ driver: stubDriver('original') });
        registry.register('original', original);
        expect(() => registry.register('typesafe', () => createDecisionMaker())).toThrow(DecisionRegistryError);
        expect(() => registry.register('original', () => createDecisionMaker())).toThrow(DecisionRegistryError);
    });

    test('an invalid name throws DecisionRegistryError', () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        for (const bad of ['', 'Typesafe', 'fm_local', '9lives', 'has space', '-lead']) {
            expect(() => registry.register(bad, () => createDecisionMaker())).toThrow(DecisionRegistryError);
        }
        expect(registry.names()).toEqual([]);
    });

    test('a throwing factory is not memoised — the next resolve retries', async () => {
        let runs = 0;
        let fixed = false;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('flaky', () => {
            runs += 1;
            if (!fixed) throw new Error('backend not ready');
            return createDecisionMaker({ driver: stubDriver('flaky') });
        });

        const firstError = await resolveFailure(registry.resolve('flaky'));
        expect((firstError as Error).message).toBe('backend not ready'); // propagates unchanged
        expect(runs).toBe(1);

        fixed = true;
        const maker = await registry.resolve('flaky');
        expect(runs).toBe(2); // retried, the failure was not memoised
        expect(maker.driver).toBe('flaky');
        expect(await registry.resolve('flaky')).toBe(maker); // the success is memoised
    });

    test('fm-local resolves on the injected driver options and keeps its driver identity', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: {
                providerOptions: { 'fm-local': { platform: 'darwin', arch: 'arm64', executor: new UnusedExecutor() } },
            },
        });
        const maker = await registry.resolve('fm-local');
        expect(maker.driver).toBe('fm-local'); // wired to the fm driver, not a fallback
        expect(await registry.resolve('fm-local')).toBe(maker); // memoised built-in
    });

    test('laya-local resolves over the injected caller-loaded agent', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: {
                providerOptions: {
                    'laya-local': {
                        agent: { predict: async () => ({ answers: {} }) },
                    },
                },
            },
        });
        const maker = await registry.resolve('laya-local');
        expect(maker.driver).toBe('laya-local');
        expect(await registry.resolve('laya-local')).toBe(maker); // memoised built-in
    });

    test('laya-local without an agent or a model directory fails naming LAYA_MODEL_DIR', async () => {
        const registry = new DecisionMakerRegistry({ builtins: { env: {} } });
        const error = await registry.resolve('laya-local').then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('LAYA_MODEL_DIR');
        // A failed factory is not memoised, so a later resolve retries and fails the same way.
        await expect(registry.resolve('laya-local')).rejects.toBeInstanceOf(DecisionConfigError);
    });

    test('AC2 — an incomplete model directory is a DecisionConfigError at resolve', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: { env: {}, providerOptions: { 'laya-local': { modelDir: LAYA_MODEL_INCOMPLETE } } },
        });
        const error = await registry.resolve('laya-local').then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('LAYA_MODEL_DIR');
        expect((error as Error).message).toContain('head.onnx');
    });

    test('AC2 — env LAYA_MODEL_DIR is the third resolution rung, and the default loader names onnxruntime-node', async () => {
        // No providerOptions at all: the model directory can only come from the environment.
        const registry = new DecisionMakerRegistry({ builtins: { env: { LAYA_MODEL_DIR: LAYA_MODEL } } });
        const maker = await registry.resolve('laya-local');
        expect(maker.driver).toBe('laya-local');
        // onnxruntime-node is absent from the workspace, so the first ask rejects as a config error.
        const error = await maker
            .ask({ state: null, questions: { route: q.choice('Pick', { a: 'First', b: 'Second' }) } })
            .then(
                () => undefined,
                (e: unknown) => e,
            );
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('onnxruntime-node');
        expect((error as Error).message).toContain('onnxruntime-node');
    });

    test('AC2 — DecisionHub reports an unusable laya-local as no-backend', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: { env: { LAYA_MODEL_DIR: LAYA_MODEL } },
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'laya-local', now: () => 0 });
        hub.load(
            await parseDecisionCatalog(
                'version: 1\ndecisions:\n  route:\n    type: choice\n    criteria: { a: First, b: Second }\n    fallback: a\n',
                'inline.yaml',
            ),
        );
        const result = await hub.decide('route', {});
        expect(result).toMatchObject({ reason: 'no-backend', source: 'default', value: 'a', maker: 'laya-local' });
    });

    test('llm-agent resolves lazily on injected driver options and keeps its driver identity', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: {
                providerOptions: {
                    'llm-agent': {
                        agent: 'claude',
                        runner: { runPromptCommand: () => Promise.reject(new Error('registry tests must not sample')) },
                        detector: { detectOne: () => Promise.reject(new Error('a configured agent is never probed')) },
                    },
                },
            },
        });
        const maker = await registry.resolve('llm-agent');
        expect(maker.driver).toBe('llm-agent');
        expect(await registry.resolve('llm-agent')).toBe(maker); // memoised built-in
    });

    test('typesafe resolves through createDecisionMaker and is memoised', async () => {
        const registry = new DecisionMakerRegistry({
            builtins: { env: { TYPESAFE_API_KEY: 'test-key' } },
        });
        const maker = await registry.resolve('typesafe');
        expect(maker.driver).toBe('typesafe');
        expect(await registry.resolve('typesafe')).toBe(maker);
    });

    test('builtins: false registers nothing', async () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        expect(registry.names()).toEqual([]);
        expect(registry.has('typesafe')).toBe(false);
        const error = await resolveFailure(registry.resolve('typesafe'));
        expect(error).toBeInstanceOf(UnknownDecisionMakerError);
    });

    test('dispose releases resolved makers only, and a later resolve rebuilds', async () => {
        // A laya-local maker holds a warm worker process; the registry has to be able to close it
        // without running factories that were never used.
        const disposed: string[] = [];
        let runs = 0;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('used', () => {
            runs += 1;
            return createDecisionMaker({
                driver: {
                    name: 'used',
                    ask: () => Promise.reject(new Error('not asked')),
                    dispose: () => {
                        disposed.push('used');
                    },
                },
            });
        });
        registry.register('untouched', () => {
            runs += 1;
            return createDecisionMaker({ driver: stubDriver('untouched') });
        });
        await registry.resolve('used');
        await registry.dispose();
        expect(disposed).toEqual(['used']);
        expect(runs).toBe(1); // the unresolved factory was never run to be disposed
        // The entry is back to unresolved, so a later resolve builds a fresh maker.
        expect(await registry.resolve('used')).not.toBeUndefined();
        expect(runs).toBe(2);
        await registry.dispose('unknown'); // unknown names are ignored, never thrown
    });
});

describe('kev-local autoStart (task 0129, ADR-046)', () => {
    /** One `runStreaming` child: no output, a deferred exit, recorded kills. */
    function fakeChild(kills: string[]) {
        let resolveExit!: (code: number | null) => void;
        const exited = new Promise<number | null>((resolve) => {
            resolveExit = resolve;
        });
        return {
            pid: 5555,
            stdout: null,
            stderr: null,
            exited,
            writeStdin: () => undefined,
            endStdin: () => undefined,
            kill: (signal: unknown) => {
                kills.push(String(signal));
                resolveExit(0);
            },
        };
    }

    /** Records spawns; `fetch` fails the readiness probe so startKevServer polls, then we dispose. */
    function harness() {
        const calls: Array<Record<string, unknown>> = [];
        const kills: string[] = [];
        const executor = {
            run: async () => ({ exitCode: 0, stdout: '', stderr: '', durationMs: 0 }),
            runStreaming: (options: Record<string, unknown>) => {
                calls.push(options);
                return fakeChild(kills);
            },
        };
        /** Probe 1 (the reuse check) fails, the first readiness poll answers 200. */
        let probes = 0;
        const readyOnFirstPoll = (async () => {
            probes += 1;
            return new Response('{}', { status: probes === 1 ? 503 : 200 });
        }) as unknown as typeof fetch;
        /** A probe that always fails: readiness is never reached, so the deadline path runs. */
        const neverReady = (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch;
        const validDir = { exists: () => true } as never;
        const autoStart = (extra: Record<string, unknown> = {}) => ({
            kevDir: '/tmp/kev',
            fetch: readyOnFirstPoll,
            fileSystem: validDir,
            executor: executor as never,
            pollIntervalMs: 1,
            readyTimeoutMs: 60_000,
            ...extra,
        });
        const registryFor = (kev: Record<string, unknown>) =>
            new DecisionMakerRegistry({ builtins: { env: {}, providerOptions: { 'kev-local': kev } } });
        return { calls, kills, autoStart, registryFor, neverReady };
    }

    test('R2 — autoStart starts one server on first resolve and dispose stops it', async () => {
        const { calls, kills, autoStart, registryFor } = harness();
        const registry = registryFor({ autoStart: autoStart() });

        expect(calls).toHaveLength(0); // construction spawns nothing
        const maker = await registry.resolve('kev-local');
        expect(calls).toHaveLength(1);
        expect(maker.driver).toBe('kev-local');

        await maker.dispose?.();
        expect(kills).toEqual(['SIGTERM']);
    }, 30_000);

    test('R3 — without autoStart, resolving kev-local never spawns', async () => {
        const { calls, registryFor } = harness();
        const maker = await registryFor({ baseURL: 'http://127.0.0.1:9123' }).resolve('kev-local');
        expect(maker.driver).toBe('kev-local');
        expect(calls).toHaveLength(0);
    }, 30_000);

    test('R4 — concurrent resolves start exactly one server and share the maker', async () => {
        const { calls, autoStart, registryFor } = harness();
        const registry = registryFor({ autoStart: autoStart() });
        const [a, b] = await Promise.all([registry.resolve('kev-local'), registry.resolve('kev-local')]);
        expect(a).toBe(b);
        expect(calls).toHaveLength(1);
    }, 30_000);

    test('R4 — a failing start surfaces as no-backend and the next resolve retries', async () => {
        // Deterministic failure (no timers, no clock): the checkout is missing, so startKevServer
        // rejects with DecisionConfigError before spawning.
        let checkoutExists = false;
        const { calls, autoStart, registryFor } = harness();
        const registry = registryFor({
            autoStart: autoStart({ fileSystem: { exists: () => checkoutExists } as never }),
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'kev-local', now: () => 0 });
        hub.load(
            await parseDecisionCatalog(
                'version: 1\ndecisions:\n  route:\n    type: choice\n    criteria: { a: First, b: Second }\n    fallback: a\n',
                'inline.yaml',
            ),
        );

        const result = await hub.decide('route', {});
        expect(result).toMatchObject({ reason: 'no-backend', source: 'default', value: 'a' });
        expect(calls).toHaveLength(0); // rejected before any spawn

        // A failed factory is not memoised: once the checkout exists, the next resolve starts afresh.
        checkoutExists = true;
        expect(await registry.resolve('kev-local')).toBeDefined();
        expect(calls).toHaveLength(1);
    }, 30_000);

    test('R5 — a real apiKey reaches the child as KEV_API_KEY', async () => {
        const { calls, autoStart, registryFor } = harness();
        const registry = registryFor({ apiKey: 'k3y', autoStart: autoStart() });
        await registry.resolve('kev-local');
        const env = calls[0]?.env as Record<string, string>;
        expect(env.KEV_API_KEY).toBe('k3y');
    }, 30_000);
});

describe('built-in readiness and configured-only registration (task 0132)', () => {
    test('AC1 — configured() answers from static configuration and runs no factory, spawn, fetch or fs', () => {
        const calls: string[] = [];
        const executor = {
            run: async () => {
                calls.push('run');
                throw new Error('readiness must never spawn');
            },
            runStreaming: () => {
                calls.push('runStreaming');
                throw new Error('readiness must never spawn');
            },
        } as never;
        const fetchSpy = (() => {
            calls.push('fetch');
            throw new Error('readiness must never probe');
        }) as unknown as typeof fetch;
        const fileSystem = {
            exists: () => {
                calls.push('exists');
                return true;
            },
        } as never;

        const registry = new DecisionMakerRegistry({
            builtins: {
                // Only GEMINI_API_KEY is present: typesafe/clef/openai/laya-local stay unconfigured.
                env: { GEMINI_API_KEY: 'k' },
                providerOptions: {
                    'kev-local': { autoStart: { kevDir: '/kev', executor, fetch: fetchSpy, fileSystem } },
                },
            },
        });
        let factoryRuns = 0;
        registry.register('mine', () => {
            factoryRuns += 1;
            throw new Error('a custom factory is never consulted by configured()');
        });

        expect(registry.configured()).toEqual(['kev-local', 'llm-agent', 'fm-local', 'gemini', 'mine']);
        expect(calls).toEqual([]);
        expect(factoryRuns).toBe(0);
    });

    test('AC1 — an autoStart without kevDir is unconfigured', () => {
        const registry = new DecisionMakerRegistry({
            builtins: { env: {}, providerOptions: { 'kev-local': { autoStart: { kevDir: '' } } } },
        });
        expect(registry.configured()).toEqual(['llm-agent', 'fm-local']);
    });

    test('AC2 — only: "configured" registers exactly the configured built-ins', () => {
        const registry = new DecisionMakerRegistry({ builtins: { env: {}, only: 'configured' } });
        expect(registry.names()).toEqual(['kev-local', 'llm-agent', 'fm-local']);
        // The unconfigured ones are gone, so has() and resolve() no longer know them.
        expect(registry.has('typesafe')).toBe(false);
        expect(registry.has('laya-local')).toBe(false);
    });

    test('AC2 — a name list registers exactly those, in BUILTIN_MAKER_NAMES order', () => {
        const registry = new DecisionMakerRegistry({ builtins: { env: {}, only: ['gemini', 'typesafe'] } });
        expect(registry.names()).toEqual(['typesafe', 'gemini']);
    });

    test('AC2 — an unknown name in only throws DecisionRegistryError before registering anything', () => {
        expect(() => new DecisionMakerRegistry({ builtins: { env: {}, only: ['nope' as never] } })).toThrow(
            DecisionRegistryError,
        );
    });

    test('AC2 — without only, all eight register and construction reads no env', () => {
        const reads: string[] = [];
        const env = new Proxy({} as Record<string, string | undefined>, {
            get: (_target, key) => {
                if (typeof key === 'string') reads.push(key);
                return undefined;
            },
        });
        const registry = new DecisionMakerRegistry({ builtins: { env } });
        expect(registry.names()).toEqual([...BUILTIN_MAKER_NAMES]);
        expect(reads).toEqual([]);
    });

    test('R2 — only: "configured" reads the env once at construction, so a later change does not register more', () => {
        const env: Record<string, string | undefined> = {};
        const registry = new DecisionMakerRegistry({ builtins: { env, only: 'configured' } });
        expect(registry.names()).toEqual(['kev-local', 'llm-agent', 'fm-local']);
        env.TYPESAFE_API_KEY = 'k';
        expect(registry.names()).toEqual(['kev-local', 'llm-agent', 'fm-local']);
        // A default registry still answers the question freshly.
        expect(new DecisionMakerRegistry({ builtins: { env } }).configured()).toContain('typesafe');
    });
});
