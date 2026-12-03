import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { type FileSystem, joinPath } from '@gobing-ai/ts-runtime';
import {
    createDecisionMaker,
    createLayaProvider,
    DecisionBackendError,
    DecisionConfigError,
    type LayaPredictor,
    type LayaQuestionDef,
    type LayaSystemOneResult,
    mapLayaAnswer,
    type ScoreAnswer,
    toLayaQuestion,
} from '../../src';
import { q } from '../../src/contract/types';

const FIXTURE = joinPath(import.meta.dir, '..', 'fixtures', 'laya-ts-v0.5.12-system-one.json');

/** A loaded laya-ts agent stub: records the predict call, answers from a scripted result. */
function agentWith(result: LayaSystemOneResult | Error) {
    const calls: Array<{ state: string; questions: Record<string, LayaQuestionDef> }> = [];
    return {
        calls,
        agent: {
            async predict(state: string, questions: Record<string, LayaQuestionDef>) {
                calls.push({ state, questions });
                if (result instanceof Error) throw result;
                return result;
            },
        },
    };
}

const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as LayaSystemOneResult;

describe('laya-local provider (task 0125)', () => {
    it('R1 — is a DecisionProvider named laya-local with no sugar, and works through createDecisionMaker', async () => {
        const { agent } = agentWith(fixture);
        const provider = createLayaProvider({ agent });
        expect(provider.name).toBe('laya-local');
        expect(typeof provider.ask).toBe('function');
        const raw = provider as unknown as Record<string, unknown>;
        expect(raw.choice).toBeUndefined();
        expect(raw.score).toBeUndefined();
        expect(raw.noul).toBeUndefined();

        const maker = createDecisionMaker({ provider });
        const answers = await maker.ask({
            state: 'context',
            questions: {
                route: q.choice('Pick a route', { a: 'First', b: 'Second' }),
                severity: q.score('Rate severity', ['low', 'medium', 'high']),
                ship: q.noul('Ship it?'),
            },
        });
        expect(answers.route.kind).toBe('choice');
        expect(answers.severity.kind).toBe('score');
        expect(answers.ship.kind).toBe('noul');
    });

    it('R3 — maps the recorded laya-ts v0.5.12 answers, dropping laya-only fields', async () => {
        const { agent } = agentWith(fixture);
        const provider = createLayaProvider({ agent });
        const answers = await provider.ask({
            state: null,
            questions: {
                route: q.choice('Pick a route', { a: 'First', b: 'Second' }),
                severity: q.score('Rate severity', ['low', 'medium', 'high']),
                ship: q.noul('Ship it?'),
            },
        });

        expect(answers.route).toEqual({
            kind: 'choice',
            label: 'b',
            confidence: 0.88,
            probabilities: { a: 0.12, b: 0.88 },
        });
        // laya reports the probability-weighted expectation; the neutral score is the rubric index.
        expect(answers.severity).toEqual({
            kind: 'score',
            score: 2,
            confidence: 0.8,
            legend: { 0: 'low', 1: 'medium', 2: 'high' },
            probabilities: { 0: 0.05, 1: 0.15, 2: 0.8 },
        });
        // NoulAnswer carries a bare probability: laya's confidence and action probability are dropped.
        expect(answers.ship).toEqual({ kind: 'noul', probability: 0.76 });
    });

    it('R6 — probabilities that already sum to 1 within 1e-6 pass through unchanged', () => {
        const answer = mapLayaAnswer(q.choice('Pick', { a: 'A', b: 'B' }), {
            type: 'choice',
            choice: 'a',
            confidence: 0.5,
            probabilities: { a: 0.5, b: 0.5000001 },
        });
        expect(answer).toMatchObject({ probabilities: { a: 0.5, b: 0.5000001 } });
    });

    it('R2 — question mapping uses the documented instruction fallbacks and criteria shapes', () => {
        expect(toLayaQuestion(q.choice('', { a: 'A' }))).toEqual({
            type: 'choice',
            instructions: 'Select the best matching option.',
            criteria: { a: 'A' },
        });
        expect(toLayaQuestion(q.score(null, ['x', 'y']))).toEqual({
            type: 'score',
            instructions: 'Evaluate according to the rubric.',
            criteria: ['x', 'y'],
        });
        expect(toLayaQuestion(q.noul())).toEqual({
            type: 'noul',
            instructions: 'Evaluate whether the proposition is true.',
        });
        expect(toLayaQuestion(q.noul('Judge', { yes: 'Yep' }))).toEqual({
            type: 'noul',
            instructions: 'Judge',
            criteria: { true: 'Yep', false: null },
        });
    });

    it('R2 — a structured state is JSON-encoded and a null state becomes the empty string', async () => {
        const { agent, calls } = agentWith(fixture);
        const provider = createLayaProvider({ agent });
        await provider.ask({ state: null, questions: { ship: q.noul('Ship?') } });
        await provider.ask({ state: { component: 'api' }, questions: { ship: q.noul('Ship?') } });
        expect(calls.map((c) => c.state)).toEqual(['', '{"component":"api"}']);
    });

    it('R4 — askWithMeta reports the served model, and omits it when laya names none', async () => {
        const { agent } = agentWith(fixture);
        const withModel = await createLayaProvider({ agent }).askWithMeta?.({
            state: null,
            questions: { ship: q.noul('Ship?') },
        });
        expect(withModel?.servedModel).toBe('laya-ts-0.5.12-system-one');

        const { agent: unmodelled } = agentWith({ answers: fixture.answers });
        const without = await createLayaProvider({ agent: unmodelled }).askWithMeta?.({
            state: null,
            questions: { ship: q.noul('Ship?') },
        });
        expect(without === undefined ? undefined : 'servedModel' in without).toBe(false);
    });

    it('R5 — a missing or unusable agent fails at construction with a DecisionConfigError naming agent', () => {
        for (const bad of [undefined, null, {}, { predict: 'nope' }]) {
            let error: unknown;
            try {
                createLayaProvider(bad as never);
            } catch (e) {
                error = e;
            }
            expect(error).toBeInstanceOf(DecisionConfigError);
            expect((error as DecisionConfigError).variable).toBe('agent');
        }
    });

    it('R5 — a predict rejection surfaces as DecisionBackendError keeping the cause', async () => {
        const cause = new Error('laya-ts validation failed');
        const { agent } = agentWith(cause);
        const error = await createLayaProvider({ agent })
            .ask({ state: null, questions: { ship: q.noul('Ship?') } })
            .then(
                () => undefined,
                (e: unknown) => e,
            );
        expect(error).toBeInstanceOf(DecisionBackendError);
        expect((error as Error).cause).toBe(cause);
    });

    it('R3 — a missing answer or a wrong answer type is a DecisionBackendError', async () => {
        for (const result of [
            { answers: {} },
            { answers: { ship: { type: 'choice', choice: 'a', probabilities: {}, confidence: 1 } } },
            { answers: { ship: { type: 'noul', noul: Number.NaN } } },
        ] as LayaSystemOneResult[]) {
            const { agent } = agentWith(result);
            await expect(
                createLayaProvider({ agent }).ask({ state: null, questions: { ship: q.noul('Ship?') } }),
            ).rejects.toBeInstanceOf(DecisionBackendError);
        }
    });

    it('maps a score answer without probabilities by rounding the reported expectation', () => {
        const answer = mapLayaAnswer(q.score('Rate', ['low', 'high']), {
            type: 'score',
            score: 1.2,
            confidence: 0.6,
            probabilities: {},
        }) as ScoreAnswer;
        expect(answer.score).toBe(1);
        expect(answer.legend).toEqual({ 0: 'low', 1: 'high' });
    });
});

describe('laya-local model-dir loading (task 0131 AC1)', () => {
    const MODEL_DIR = joinPath(import.meta.dir, '..', 'fixtures', 'laya-model');
    const INCOMPLETE_DIR = joinPath(import.meta.dir, '..', 'fixtures', 'laya-model-incomplete');
    const QUESTIONS = {
        route: q.choice('Pick a route', { a: 'First', b: 'Second' }),
        severity: q.score('Rate severity', ['low', 'medium', 'high']),
        ship: q.noul('Ship it?'),
    };

    /** A loaded-agent stub recording asks and dispose calls. */
    function ownedPredictor(failFirst = false) {
        const asks: string[] = [];
        let disposed = 0;
        let calls = 0;
        return {
            asks,
            get disposed() {
                return disposed;
            },
            async load(): Promise<LayaPredictor> {
                calls += 1;
                if (failFirst && calls === 1) throw new Error('model not readable');
                const loaded: LayaPredictor & { dispose(): void } = {
                    async predict(state: string) {
                        asks.push(state);
                        return fixture;
                    },
                    dispose() {
                        disposed += 1;
                    },
                };
                return loaded;
            },
        };
    }

    it('loads once on the first ask, maps answers, disposes the owned agent, and reloads after dispose', async () => {
        const stub = ownedPredictor();
        const loads: Array<{ modelDir: string; opts: { device: string } }> = [];
        const provider = createLayaProvider({
            modelDir: MODEL_DIR,
            loadAgent: async (modelDir, opts) => {
                loads.push({ modelDir, opts });
                return await stub.load();
            },
        });

        const first = await provider.ask({ state: 'context', questions: QUESTIONS });
        const second = await provider.ask({ state: 'context', questions: QUESTIONS });
        expect(loads).toEqual([{ modelDir: MODEL_DIR, opts: { device: 'cpu' } }]);
        expect(stub.asks).toEqual(['context', 'context']);
        // Both asks map through the same path as the { agent } form — the recorded fixture answers.
        expect(first.route).toEqual({
            kind: 'choice',
            label: 'b',
            confidence: 0.88,
            probabilities: { a: 0.12, b: 0.88 },
        });
        expect(second.ship).toEqual({ kind: 'noul', probability: 0.76 });
        expect(stub.disposed).toBe(0);

        await provider.dispose?.();
        expect(stub.disposed).toBe(1);

        // R2: dispose drops the agent, so the next ask loads again.
        await provider.ask({ state: 'context', questions: QUESTIONS });
        expect(loads).toHaveLength(2);
    });

    it('passes an explicit device through to the loader', async () => {
        const stub = ownedPredictor();
        const loads: Array<{ device: string }> = [];
        const provider = createLayaProvider({
            modelDir: MODEL_DIR,
            device: 'cuda',
            loadAgent: async (_modelDir, opts) => {
                loads.push(opts);
                return await stub.load();
            },
        });
        await provider.ask({ state: null, questions: QUESTIONS });
        expect(loads).toEqual([{ device: 'cuda' }]);
    });

    it('disposes the loaded agent through the maker seam, so registry.dispose reaches it', async () => {
        const stub = ownedPredictor();
        const provider = createLayaProvider({ modelDir: MODEL_DIR, loadAgent: async () => await stub.load() });
        const maker = createDecisionMaker({ provider });
        await maker.ask({ state: null, questions: QUESTIONS });
        await maker.dispose?.();
        expect(stub.disposed).toBe(1);
    });

    it('retries a failed load on the next ask instead of memoising the failure', async () => {
        const stub = ownedPredictor(true);
        let calls = 0;
        const provider = createLayaProvider({
            modelDir: MODEL_DIR,
            loadAgent: async () => {
                calls += 1;
                return await stub.load();
            },
        });
        const error = await provider.ask({ state: null, questions: QUESTIONS }).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect((error as Error).message).toBe('model not readable');
        expect(calls).toBe(1);

        const answers = await provider.ask({ state: null, questions: QUESTIONS });
        expect(answers.route?.kind).toBe('choice');
        expect(calls).toBe(2);
    });

    it('a load superseded by dispose neither clobbers the next load nor leaks its agent', async () => {
        // Each loadAgent call returns a promise the test settles by hand.
        const pending: Array<{ resolve: (p: LayaPredictor) => void; reject: (e: Error) => void }> = [];
        const provider = createLayaProvider({
            modelDir: MODEL_DIR,
            loadAgent: () =>
                new Promise<LayaPredictor>((resolve, reject) => {
                    pending.push({ resolve, reject });
                }),
        });
        const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

        // Stale rejection: load A is superseded by dispose; load B starts; A rejecting must not drop B.
        const askA = provider.ask({ state: 'a', questions: QUESTIONS }).catch((e: unknown) => e);
        await settle();
        const disposing = provider.dispose?.();
        const askB = provider.ask({ state: 'b', questions: QUESTIONS });
        await settle();
        pending[0]?.reject(new Error('stale load failed'));
        await disposing;
        expect(((await askA) as Error).message).toBe('stale load failed');
        const askC = provider.ask({ state: 'c', questions: QUESTIONS });
        await settle();
        expect(pending).toHaveLength(2); // C shares B instead of starting a third load

        const stub = ownedPredictor();
        pending[1]?.resolve(await stub.load());
        await Promise.all([askB, askC]);
        expect(stub.asks).toEqual(['b', 'c']);

        // Stale success: a load that resolves after dispose began is disposed, never adopted.
        const late = ownedPredictor();
        await provider.dispose?.();
        const askD = provider.ask({ state: 'd', questions: QUESTIONS });
        await settle();
        const disposingD = provider.dispose?.();
        pending[2]?.resolve(await late.load());
        await disposingD;
        await askD.catch(() => undefined);
        expect(late.disposed).toBe(1);
        const askE = provider.ask({ state: 'e', questions: QUESTIONS });
        await settle();
        expect(pending).toHaveLength(4); // the disposed agent was not kept as the predictor
        pending[3]?.resolve(await ownedPredictor().load());
        await askE;
    });

    it('validates the model directory at construction', () => {
        for (const [modelDir, missingFile] of [
            [INCOMPLETE_DIR, 'head.onnx'],
            [joinPath(import.meta.dir, '..', 'fixtures', 'no-such-laya-model'), 'rl_agent_config.json'],
        ] as const) {
            let error: unknown;
            try {
                createLayaProvider({ modelDir, loadAgent: async () => ({ predict: async () => fixture }) });
            } catch (e) {
                error = e;
            }
            expect(error).toBeInstanceOf(DecisionConfigError);
            expect((error as DecisionConfigError).variable).toBe('LAYA_MODEL_DIR');
            expect((error as Error).message).toContain(missingFile);
        }
    });

    it('rejects an empty modelDir naming modelDir', () => {
        let error: unknown;
        try {
            createLayaProvider({ modelDir: '', loadAgent: async () => ({ predict: async () => fixture }) });
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('modelDir');
    });

    it('a model dir without a tokenizer in either documented location is a DecisionConfigError', async () => {
        const fileSystem = {
            exists: (path: string) => !path.endsWith('.json') || path.endsWith('rl_agent_config.json'),
        } as unknown as FileSystem;
        let error: unknown;
        try {
            createLayaProvider({
                modelDir: MODEL_DIR,
                fileSystem,
                loadAgent: async () => ({ predict: async () => fixture }),
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as Error).message).toContain('tokenizer');
    });

    it('accepts tokenizer/tokenizer.json when no top-level tokenizer.json exists', async () => {
        const fileSystem = {
            exists: (path: string) => !path.endsWith('laya-model/tokenizer.json'),
        } as unknown as FileSystem;
        const stub = ownedPredictor();
        const provider = createLayaProvider({
            modelDir: MODEL_DIR,
            fileSystem,
            loadAgent: async () => await stub.load(),
        });
        const answers = await provider.ask({ state: null, questions: QUESTIONS });
        expect(answers.route?.kind).toBe('choice');
    });
});
