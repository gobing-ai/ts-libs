import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { joinPath } from '@gobing-ai/ts-runtime';
import {
    type Answer,
    type AnswersFor,
    type ChoiceAnswer,
    createDecisionHub,
    createDecisionMaker,
    createTypesafeProvider,
    type DecideOptions,
    DecisionBackendError,
    DecisionCatalogError,
    DecisionConfigError,
    DecisionHub,
    DecisionInputError,
    type DecisionMaker,
    DecisionMakerRegistry,
    type DecisionProvider,
    type DecisionResult,
    type DecisionState,
    DecisionTimeoutError,
    type Json,
    type NoulAnswer,
    parseDecisionCatalog,
    type Question,
    type ScoreAnswer,
    UnknownDecisionError,
    UnknownDecisionMakerError,
} from '../src';
import { requestBodyText, streamedJson } from './helpers/sdk-fetch';

const EXAMPLES_PATH = joinPath(import.meta.dir, '..', 'examples', 'decisions.yaml');
const OUTPUT_DIR = joinPath(import.meta.dir, 'output');

/** The repeatable e2e artifact: every decide result of this suite, in run order. */
const transcript: Array<{ case: string } & DecisionResult> = [];

afterAll(() => {
    // Compare recorded evidence without letting a failed or filtered run overwrite it.
    const expected = JSON.parse(readFileSync(joinPath(OUTPUT_DIR, 'hub-e2e-transcript.json'), 'utf8'));
    expect(expected.suite).toBe('hub-e2e');
    for (const result of transcript) expect(expected.results).toContainEqual(result);
});

interface AskRequest {
    state: DecisionState;
    questions: Record<string, Question>;
    model?: string;
}

/**
 * Scripted DecisionProvider: records every ask request so the suite can assert
 * the exact question map, state and model the hub sent, and answers from a
 * per-test script. Registered into the hub's registry BY NAME.
 */
class ScriptedDriver implements DecisionProvider {
    readonly name: string;
    readonly requests: AskRequest[] = [];
    respond: (req: AskRequest) => Record<string, Answer> = () => ({});

    constructor(name: string) {
        this.name = name;
    }

    ask(req: AskRequest): Promise<Record<string, Answer>> {
        this.requests.push(req);
        return Promise.resolve(this.respond(req));
    }
}

/** Hub over scripted drivers registered by name; deterministic clock so durationMs is stable. */
function makeHub(drivers: ScriptedDriver[], options: { defaultMaker?: string } = {}): DecisionHub {
    const registry = new DecisionMakerRegistry({ builtins: false });
    for (const driver of drivers) registry.register(driver.name, () => createDecisionMaker({ driver }));
    return new DecisionHub({
        registry,
        defaultMaker: options.defaultMaker ?? drivers[0]?.name,
        now: () => 0,
    });
}

/** Hub with the two maker names examples/decisions.yaml names: typesafe (default) and laya-local. */
async function examplesHub(): Promise<{ hub: DecisionHub; typesafe: ScriptedDriver; laya: ScriptedDriver }> {
    const typesafe = new ScriptedDriver('typesafe');
    const laya = new ScriptedDriver('laya-local');
    const hub = makeHub([typesafe, laya]);
    await hub.loadFile(EXAMPLES_PATH);
    return { hub, typesafe, laya };
}

/**
 * Direct DecisionMaker double: registered as a maker OBJECT, never wrapped by
 * `createDecisionMaker`, so the hub itself is the only validator. The sugar
 * methods are part of the maker interface but `decide` only ever calls `ask`.
 */
class DirectMaker implements DecisionMaker {
    readonly driver: string;
    readonly requests: AskRequest[] = [];
    respond: (req: AskRequest) => Record<string, Answer> = () => ({});

    constructor(name: string) {
        this.driver = name;
    }

    ask<const Q extends Record<string, Question>>(req: {
        state: DecisionState;
        questions: Q;
        model?: string;
    }): Promise<AnswersFor<Q>> {
        this.requests.push(req);
        return Promise.resolve(this.respond(req) as unknown as AnswersFor<Q>);
    }

    choice<const L extends string>(): Promise<ChoiceAnswer<L>> {
        throw new Error('unused: the hub only calls ask');
    }

    score(): Promise<ScoreAnswer> {
        throw new Error('unused: the hub only calls ask');
    }

    noul(): Promise<NoulAnswer> {
        throw new Error('unused: the hub only calls ask');
    }
}

/** One decision per answer kind, floor 0.5 so only answer validation can reject a scripted answer. */
const DIRECT_CATALOG = `version: 1
defaults:
  minConfidence: 0.5
decisions:
  pick:
    type: choice
    parameters:
      topic: string
    criteria: { alpha: First, beta: Second }
    fallback: beta
  grade:
    type: score
    criteria:
      - Low
      - Mid
      - High
    fallback: 1
  ship:
    type: noul
    fallback: false
`;

/** Hub whose only maker is registered directly, plus its scripted double. */
async function directHub(name = 'custom'): Promise<{ hub: DecisionHub; maker: DirectMaker }> {
    const maker = new DirectMaker(name);
    const registry = new DecisionMakerRegistry({ builtins: false });
    registry.register(name, maker);
    const hub = new DecisionHub({ registry, defaultMaker: name, now: () => 0 });
    await loadInline(hub, DIRECT_CATALOG);
    return { hub, maker };
}

/** Load an inline YAML catalog into the hub (bypasses the filesystem; source must still be .yaml). */
async function loadInline(hub: DecisionHub, yaml: string, source = 'inline.yaml'): Promise<void> {
    hub.load(await parseDecisionCatalog(yaml, source));
}

/** Run decide and record the result in the transcript artifact. */
async function decideAndRecord(
    name: string,
    hub: DecisionHub,
    id: string,
    input?: Record<string, Json>,
    options?: DecideOptions,
): Promise<DecisionResult> {
    const result = await hub.decide(id, input, options);
    transcript.push({ case: name, ...result });
    return result;
}

/** The single recorded request of a driver, failing loudly when the hub called it not exactly once. */
function singleRequest(driver: ScriptedDriver): AskRequest {
    if (driver.requests.length !== 1) {
        throw new Error(`driver "${driver.name}" recorded ${driver.requests.length} requests, expected exactly 1`);
    }
    return driver.requests[0] as AskRequest;
}

function choiceAnswer(
    id: string,
    label: string,
    confidence: number,
    labels: readonly string[],
): Record<string, Answer> {
    const others = (1 - confidence) / Math.max(labels.length - 1, 1);
    return {
        [id]: {
            kind: 'choice',
            label,
            confidence,
            probabilities: Object.fromEntries(labels.map((name) => [name, name === label ? confidence : others])),
        },
    };
}

function scoreAnswer(id: string, score: number, confidence: number, levels: number): Record<string, Answer> {
    const indices = Array.from({ length: levels }, (_, i) => i);
    return {
        [id]: {
            kind: 'score',
            score,
            confidence,
            legend: Object.fromEntries(indices.map((i) => [i, `level ${i}`])),
            probabilities: Object.fromEntries(
                indices.map((i) => [i, i === Math.round(score) ? confidence : (1 - confidence) / (levels - 1)]),
            ),
        },
    };
}

function noulAnswer(id: string, probability: number): Record<string, Answer> {
    return { [id]: { kind: 'noul', probability } };
}

/** Capture an expected rejection (decide or load) and return the error for field assertions. */
async function failureOf(promise: Promise<unknown>): Promise<Error> {
    return promise.then(
        () => {
            throw new Error('expected the call to reject');
        },
        (error: unknown) => {
            expect(error).toBeInstanceOf(Error);
            return error as Error;
        },
    );
}

describe('DecisionHub load and discovery (AC1/AC2)', () => {
    test('loads examples/decisions.yaml, lists summaries and describes the served contract', async () => {
        const { hub } = await examplesHub();
        expect(hub.list().map((d) => d.id)).toEqual(['category', 'bug_severity', 'refund_requested']);
        expect(hub.list()[0]).toEqual({
            id: 'category',
            type: 'choice',
            description: 'Route an inbound support ticket',
            source: EXAMPLES_PATH,
        });
        expect(hub.list()[1]).toEqual({
            id: 'bug_severity',
            type: 'score',
            description: 'How severe is the reported bug?',
            source: EXAMPLES_PATH,
        });

        const category = hub.describe('category');
        expect(category.minConfidence).toBe(0.7); // catalog defaults floor
        expect(category.maker).toBe('typesafe'); // catalog defaults maker
        expect(category.model).toBe('jev-latest');
        expect(category.fallback).toBe('account');
        expect(category.parameters.instructions).toEqual({
            name: 'instructions',
            type: 'string',
            required: false,
            default: '',
        });
        expect(category.parameters.channel).toMatchObject({
            type: 'enum',
            values: ['email', 'chat'],
            default: 'email',
        });

        // Effective overrides: decision-level floor and maker win over catalog defaults.
        expect(hub.describe('refund_requested').minConfidence).toBe(0.8);
        expect(hub.describe('bug_severity').maker).toBe('laya-local');
    });

    test('rejects a duplicate decision id across catalogs, naming both sources, and registers nothing', async () => {
        const { hub } = await examplesHub();
        const error = await failureOf(
            loadInline(
                hub,
                `version: 1
decisions:
  brand_new:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
  category:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
                'duplicate.yaml',
            ),
        );
        expect(error).toBeInstanceOf(DecisionCatalogError);
        const duplicate = error as DecisionCatalogError;
        expect(duplicate.message).toContain('duplicate.yaml');
        expect(duplicate.message).toContain(EXAMPLES_PATH);
        expect(duplicate.decisionId).toBe('category');
        expect(duplicate.source).toBe('duplicate.yaml');
        // All-or-nothing: brand_new was in the offending catalog and must not be registered either.
        expect(hub.list().map((d) => d.id)).toEqual(['category', 'bug_severity', 'refund_requested']);
    });

    test('rejects a decision naming an unregistered maker (field maker) and registers nothing', async () => {
        const { hub } = await examplesHub();
        const error = await failureOf(
            loadInline(
                hub,
                `version: 1
decisions:
  ok_choice:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
  bad_maker:
    type: choice
    maker: missing-maker
    criteria: { a: First, b: Second }
    fallback: a
`,
            ),
        );
        expect(error).toBeInstanceOf(DecisionCatalogError);
        const catalogError = error as DecisionCatalogError;
        expect(catalogError.field).toBe('maker');
        expect(catalogError.decisionId).toBe('bad_maker');
        expect(hub.list().map((d) => d.id)).not.toContain('ok_choice');
    });

    test('rejects unregistered defaults.maker for the whole catalog (field maker)', async () => {
        const { hub } = await examplesHub();
        const error = await failureOf(
            loadInline(
                hub,
                `version: 1
defaults:
  maker: missing-default
decisions:
  ok_choice:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
            ),
        );
        expect(error).toBeInstanceOf(DecisionCatalogError);
        const catalogError = error as DecisionCatalogError;
        expect(catalogError.field).toBe('maker');
        expect(catalogError.decisionId).toBeUndefined();
        expect(hub.list().map((d) => d.id)).toEqual(['category', 'bug_severity', 'refund_requested']);
    });
});

describe('DecisionHub caller errors (AC7/AC10) — named errors before any backend call', () => {
    test('unknown id throws UnknownDecisionError from decide and describe without touching a maker', async () => {
        const { hub, typesafe, laya } = await examplesHub();
        const error = await failureOf(hub.decide('nope', { instructions: 'x' }));
        expect(error).toBeInstanceOf(UnknownDecisionError);
        expect((error as UnknownDecisionError).decisionId).toBe('nope');
        expect(() => hub.describe('nope')).toThrow(UnknownDecisionError);
        expect(typesafe.requests).toHaveLength(0);
        expect(laya.requests).toHaveLength(0);
    });

    test('invalid input throws DecisionInputError before any backend call', async () => {
        const { hub, typesafe, laya } = await examplesHub();
        const missing = await failureOf(hub.decide('bug_severity', {}));
        expect(missing).toBeInstanceOf(DecisionInputError);
        expect((missing as DecisionInputError).param).toBe('component');

        const unknown = await failureOf(hub.decide('category', { instructions: 'x', channel: 'fax' }));
        expect((unknown as DecisionInputError).param).toBe('channel');
        expect(typesafe.requests).toHaveLength(0);
        expect(laya.requests).toHaveLength(0);
    });

    test('unregistered per-call maker throws UnknownDecisionMakerError before any backend call', async () => {
        const { hub, typesafe, laya } = await examplesHub();
        const error = await failureOf(hub.decide('category', { instructions: 'x' }, { maker: 'nope' }));
        expect(error).toBeInstanceOf(UnknownDecisionMakerError);
        expect((error as UnknownDecisionMakerError).name).toBe('nope');
        expect(typesafe.requests).toHaveLength(0);
        expect(laya.requests).toHaveLength(0);
    });

    test('constructor throws UnknownDecisionMakerError for an unregistered defaultMaker', () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        expect(() => new DecisionHub({ registry, defaultMaker: 'absent' })).toThrow(UnknownDecisionMakerError);
    });
});

describe('DecisionHub.decide happy paths (AC3/AC4/AC8/AC9)', () => {
    test('sends exactly one substituted Jev question with state and model, and returns the answer', async () => {
        const { hub, typesafe, laya } = await examplesHub();
        typesafe.respond = () =>
            choiceAnswer('category', 'billing', 0.9, ['bug_report', 'billing', 'feature_request', 'account']);

        const result = await decideAndRecord('choice accepted', hub, 'category', {
            instructions: 'Cannot log in',
            channel: 'chat',
        });

        const asked = singleRequest(typesafe);
        expect(laya.requests).toHaveLength(0); // exactly one maker driven
        expect(asked.questions.category).toEqual({
            kind: 'choice',
            prompt: 'Classify this chat ticket: Cannot log in', // ${params.*} substituted into instructions
            labels: {
                bug_report: 'The user is reporting something that is broken or producing errors',
                billing: 'Charges, invoices, refunds, subscriptions',
                feature_request: 'The user is requesting new functionality',
                account: 'Login, permissions, profile, security',
            },
        });
        expect(asked.state).toEqual({ channel: 'chat' }); // declared params only; instructions and nulls excluded
        expect(asked.model).toBe('jev-latest'); // catalog defaults.model forwarded

        expect(result).toEqual({
            id: 'category',
            type: 'choice',
            value: 'billing',
            confidence: 0.9,
            source: 'model',
            reason: 'accepted',
            maker: 'typesafe',
            durationMs: 0,
        });
    });

    test('every maker-precedence step: per-call > decision > catalog defaults > hub defaultMaker', async () => {
        const perCall = new ScriptedDriver('maker-percall');
        const catalogLevel = new ScriptedDriver('maker-catalog');
        const decisionLevel = new ScriptedDriver('maker-decision');
        const hubDefault = new ScriptedDriver('maker-default');
        const hub = makeHub([perCall, catalogLevel, decisionLevel, hubDefault], { defaultMaker: 'maker-default' });
        await loadInline(
            hub,
            `version: 1
defaults:
  maker: maker-catalog
decisions:
  plain_choice:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
  pinned_choice:
    type: choice
    maker: maker-decision
    criteria: { a: First, b: Second }
    fallback: b
`,
        );
        const answerFirst = (req: AskRequest) =>
            choiceAnswer(Object.keys(req.questions)[0] as string, 'a', 0.9, ['a', 'b']);
        perCall.respond = answerFirst;
        catalogLevel.respond = answerFirst;
        decisionLevel.respond = answerFirst;
        hubDefault.respond = answerFirst;

        // Catalog defaults.maker beats the hub defaultMaker.
        expect((await decideAndRecord('precedence: catalog defaults', hub, 'plain_choice')).maker).toBe(
            'maker-catalog',
        );
        // Decision maker beats catalog defaults.
        expect((await decideAndRecord('precedence: decision maker', hub, 'pinned_choice')).maker).toBe(
            'maker-decision',
        );
        // Per-call maker beats everything.
        expect(
            (await decideAndRecord('precedence: per-call maker', hub, 'pinned_choice', {}, { maker: 'maker-percall' }))
                .maker,
        ).toBe('maker-percall');
        expect(singleRequest(perCall).questions.pinned_choice).toBeDefined();
        expect(catalogLevel.requests).toHaveLength(1);
        expect(decisionLevel.requests).toHaveLength(1);
        expect(hubDefault.requests).toHaveLength(0); // the named levels all outranked the hub default

        // Hub defaultMaker used when neither the decision nor the catalog names a maker.
        const bare = makeHub([hubDefault]);
        await loadInline(
            bare,
            `version: 1
decisions:
  bare_choice:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        expect((await decideAndRecord('precedence: hub defaultMaker', bare, 'bare_choice')).maker).toBe(
            'maker-default',
        );
    });

    test('model precedence: decision model wins over catalog defaults; omitted when neither declares one', async () => {
        const driver = new ScriptedDriver('model-check');
        driver.respond = (req) => choiceAnswer(Object.keys(req.questions)[0] as string, 'a', 0.9, ['a', 'b']);
        const hub = makeHub([driver]);
        await loadInline(
            hub,
            `version: 1
defaults:
  model: defaults-model
decisions:
  modeled:
    type: choice
    model: decision-model
    criteria: { a: First, b: Second }
    fallback: a
  unmodeled:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        await decideAndRecord('model: decision wins', hub, 'modeled');
        expect(singleRequest(driver).model).toBe('decision-model');

        driver.requests.length = 0;
        await decideAndRecord('model: catalog default', hub, 'unmodeled');
        expect(singleRequest(driver).model).toBe('defaults-model');

        driver.requests.length = 0;
        await loadInline(
            hub,
            `version: 1
decisions:
  plain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        await decideAndRecord('model: omitted', hub, 'plain');
        expect('model' in singleRequest(driver)).toBe(false);
    });

    test('score decision: fractional expected score through the decision-level maker', async () => {
        const { hub, laya, typesafe } = await examplesHub();
        laya.respond = () => scoreAnswer('bug_severity', 1.5, 0.85, 3);

        const result = await decideAndRecord('score accepted', hub, 'bug_severity', { component: 'api' });
        const asked = singleRequest(laya);
        expect(typesafe.requests).toHaveLength(0); // decision.maker routed, defaults.maker not used
        expect(asked.questions.bug_severity).toEqual({
            kind: 'score',
            prompt: 'How severe is the reported bug?', // no authored instructions -> the description
            rubric: [
                'Cosmetic; no impact to functionality',
                'Broken or degraded feature in api; workaround exists', // ${params.component} substituted
                'Blocking issue; no workaround exists',
            ],
        });
        expect(asked.state).toEqual({ component: 'api', affected_users: 10 }); // declared default filled
        expect(result).toEqual({
            id: 'bug_severity',
            type: 'score',
            value: 1.5, // expected score may fall between levels
            confidence: 0.85,
            source: 'model',
            reason: 'accepted',
            maker: 'laya-local',
            durationMs: 0,
        });
    });

    test('noul decision: yes/no outcome mapping, caller text as state, and the accepted path above the floor', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => noulAnswer('refund_requested', 0.9);
        const result = await decideAndRecord('noul accepted', hub, 'refund_requested', { instructions: 'refund?' });
        expect(singleRequest(typesafe).questions.refund_requested).toEqual({
            kind: 'noul',
            prompt: 'Does the customer ask for a refund?',
            yes: 'The customer explicitly asks for money back', // criteria.true -> yes
            no: 'Anything else', // criteria.false -> no
        });
        expect(singleRequest(typesafe).state).toEqual({ input: 'refund?' }); // caller text is evidence, not the question
        expect(result).toEqual({
            id: 'refund_requested',
            type: 'noul',
            value: true,
            confidence: 0.9,
            source: 'model',
            reason: 'accepted', // 0.9 >= the declared 0.8 floor
            maker: 'typesafe',
            durationMs: 0,
            probability: 0.9,
        });
    });

    test('noul at the p >= 0.5 boundary with a floor the answer can meet', async () => {
        const driver = new ScriptedDriver('boundary');
        const hub = makeHub([driver]);
        await loadInline(
            hub,
            `version: 1
decisions:
  coin:
    type: noul
    minConfidence: 0.5
    fallback: false
`,
        );
        driver.respond = () => noulAnswer('coin', 0.5);
        const atHalf = await decideAndRecord('noul boundary at half', hub, 'coin');
        expect(atHalf).toEqual({
            id: 'coin',
            type: 'noul',
            value: true, // p >= 0.5
            confidence: 0.5, // max(p, 1-p)
            source: 'model',
            reason: 'accepted', // 0.5 meets the 0.5 floor exactly
            maker: 'boundary',
            durationMs: 0,
            probability: 0.5,
        });

        driver.respond = () => noulAnswer('coin', 0.45);
        const below = await decideAndRecord('noul boundary below half', hub, 'coin');
        expect(below).toEqual({
            id: 'coin',
            type: 'noul',
            value: false, // p < 0.5 flips the value even though confidence max(p,1-p) passes
            confidence: 0.55,
            source: 'model',
            reason: 'accepted',
            maker: 'boundary',
            durationMs: 0,
            probability: 0.45,
        });
    });
});

describe('DecisionHub.decide fallbacks (AC5/AC6) — never rejects for backend outcomes', () => {
    test('low-confidence choice returns the declared fallback with the observed confidence', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () =>
            choiceAnswer('category', 'billing', 0.5, ['bug_report', 'billing', 'feature_request', 'account']);
        const result = await decideAndRecord('low-confidence choice', hub, 'category', { instructions: 'x' });
        expect(result).toEqual({
            id: 'category',
            type: 'choice',
            value: 'account', // declared fallback
            confidence: 0.5, // observed
            source: 'default',
            reason: 'low-confidence',
            maker: 'typesafe',
            durationMs: 0,
        });
    });

    test('noul below the declared floor returns the fallback with the observed probability', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => noulAnswer('refund_requested', 0.5);
        // p=0.5 gives confidence max(0.5, 0.5)=0.5, below the declared 0.8 floor: value flips to the fallback.
        const result = await decideAndRecord('low-confidence noul', hub, 'refund_requested', {
            instructions: 'maybe?',
        });
        expect(result).toEqual({
            id: 'refund_requested',
            type: 'noul',
            value: false,
            probability: 0.5,
            confidence: 0.5, // observed, below the floor
            source: 'default',
            reason: 'low-confidence',
            maker: 'typesafe',
            durationMs: 0,
        });
    });

    test('a parameterless decision reaches the TypeSafe wire with an empty state, never a missing one', async () => {
        // The hub sends null when a decision declares nothing but the implicit instructions parameter,
        // and the live API answers 422 "state: Field required" for that (measured 2026-10-11: null and
        // undefined are both rejected, '' is answered). The typesafe driver maps it, so this pins the
        // whole composition — hub state → driver → wire body — not just the driver.
        const bodies: Record<string, unknown>[] = [];
        const recordingFetch = (async (_input: unknown, init?: RequestInit) => {
            bodies.push(JSON.parse(requestBodyText(init)) as Record<string, unknown>);
            return streamedJson({
                model: 'stub',
                answers: {
                    plain: { type: 'choice', choice: 'a', confidence: 0.9, probabilities: { a: 0.9, b: 0.1 } },
                },
            });
        }) as unknown as typeof fetch;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('typesafe', () =>
            createDecisionMaker({
                provider: createTypesafeProvider({ apiKey: 'test-key', fetch: recordingFetch, maxRetries: 0 }),
            }),
        );
        const hub = new DecisionHub({ registry, defaultMaker: 'typesafe', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  plain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: b
`,
        );
        const result = await decideAndRecord('state: parameterless decision sends an empty state', hub, 'plain');
        expect(result.reason).toBe('accepted');
        expect('state' in (bodies[0] ?? {})).toBe(true);
        expect(bodies[0]?.state).toBe('');
    });

    test('backend missing: the typesafe built-in without a key resolves to no-backend', async () => {
        // Real composition path: the builtin factory throws a DecisionConfigError while the maker is
        // resolved (before any ask), which the hub classifies as no-backend.
        const registry = new DecisionMakerRegistry({ builtins: { env: {} } });
        const hub = new DecisionHub({ registry, defaultMaker: 'typesafe', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  plain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        const result = await decideAndRecord('no-backend: missing key', hub, 'plain');
        expect(result).toEqual({
            id: 'plain',
            type: 'choice',
            value: 'a',
            confidence: null,
            source: 'default',
            reason: 'no-backend',
            maker: 'typesafe',
            durationMs: 0,
            error: { name: 'DecisionConfigError', message: 'typesafe: missing TYPESAFE_API_KEY' },
        });
    });

    test('a factory that throws resolves to no-backend; a later resolve may retry', async () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        let fixed = false;
        registry.register('boom', () => {
            if (!fixed) throw new Error('driver construction failed');
            return createDecisionMaker({ provider: new ScriptedDriver('boom') });
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'boom', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  plain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: b
`,
        );
        const failed = await decideAndRecord('no-backend: factory throws', hub, 'plain');
        expect(failed).toEqual({
            id: 'plain',
            type: 'choice',
            value: 'b',
            confidence: null,
            source: 'default',
            reason: 'no-backend',
            maker: 'boom',
            durationMs: 0,
            error: { name: 'Error', message: 'driver construction failed' },
        });

        fixed = true;
        expect((await registry.resolve('boom')).driver).toBe('boom'); // the failed factory was not memoised
    });

    test('timeout resolves to the declared fallback with reason timeout', async () => {
        const { hub, laya } = await examplesHub();
        laya.respond = () => {
            throw new DecisionTimeoutError('driver timed out', 5000);
        };
        const result = await decideAndRecord('timeout', hub, 'bug_severity', { component: 'api' });
        expect(result).toEqual({
            id: 'bug_severity',
            type: 'score',
            value: 1,
            confidence: null,
            source: 'default',
            reason: 'timeout',
            maker: 'laya-local',
            durationMs: 0,
            error: { name: 'DecisionTimeoutError', message: 'driver timed out' },
        });
    });

    test('invalid and mismatched answers resolve to reason error', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => ({}); // missing answer for the question key
        const missing = await decideAndRecord('error: missing answer', hub, 'category', { instructions: 'x' });
        expect(missing).toEqual({
            id: 'category',
            type: 'choice',
            value: 'account',
            confidence: null,
            source: 'default',
            reason: 'error',
            maker: 'typesafe',
            durationMs: 0,
            error: {
                name: 'DecisionBackendError',
                message: 'Invalid decision response: answer names do not match questions',
            },
        });

        typesafe.requests.length = 0;
        typesafe.respond = () => noulAnswer('category', 0.9); // wrong answer kind for a choice question
        const wrongKind = await decideAndRecord('error: mismatched answer kind', hub, 'category', {
            instructions: 'x',
        });
        expect(wrongKind).toMatchObject({ type: 'choice', value: 'account', confidence: null, reason: 'error' });

        typesafe.requests.length = 0;
        const malformed = choiceAnswer('category', 'billing', 0.9, [
            'bug_report',
            'billing',
            'feature_request',
            'account',
        ]);
        const malformedAnswer = malformed.category;
        if (malformedAnswer?.kind !== 'choice') throw new Error('expected a choice answer');
        malformedAnswer.probabilities.bug_report = 0.5; // probability mass no longer sums to 1
        typesafe.respond = () => malformed;
        const badMass = await decideAndRecord('error: unnormalized answer mass', hub, 'category', {
            instructions: 'x',
        });
        expect(badMass).toMatchObject({
            type: 'choice',
            value: 'account',
            confidence: null,
            source: 'default',
            reason: 'error',
            maker: 'typesafe',
        });
        expect(typesafe.requests).toHaveLength(1);
    });

    test('unnormalized score mass selects the declared fallback after one request', async () => {
        const { hub, laya } = await examplesHub();
        const malformed = scoreAnswer('bug_severity', 1.5, 0.9, 3);
        const value = malformed.bug_severity;
        if (value?.kind !== 'score') throw new Error('expected score answer');
        value.probabilities = { 0: 0.2, 1: 0.2, 2: 0.1 };
        laya.respond = () => malformed;
        expect(await hub.decide('bug_severity', { component: 'api' })).toMatchObject({
            type: 'score',
            value: 1,
            confidence: null,
            source: 'default',
            reason: 'error',
            maker: 'laya-local',
        });
        expect(laya.requests).toHaveLength(1);
    });

    test('templates are always substituted and empty caller instructions render as empty text', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () =>
            choiceAnswer('category', 'account', 0.9, ['bug_report', 'billing', 'feature_request', 'account']);
        await decideAndRecord('empty instructions', hub, 'category');
        const asked = singleRequest(typesafe);
        expect(asked.questions.category).toMatchObject({ kind: 'choice', prompt: 'Classify this email ticket: ' });
        expect(JSON.stringify(asked)).not.toContain('${params.'); // nothing unsubstituted reaches the wire
    });
});

describe('createDecisionHub (AC11) — one call to a ready hub', () => {
    test('builds over two catalog files with registered makers and serves decide end to end', async () => {
        const typesafe = new ScriptedDriver('typesafe');
        const laya = new ScriptedDriver('laya-local');
        const scorer = new ScriptedDriver('scorer');
        typesafe.respond = () =>
            choiceAnswer('category', 'bug_report', 0.9, ['bug_report', 'billing', 'feature_request', 'account']);
        scorer.respond = () => scoreAnswer('triage_priority', 1, 0.8, 2);

        const extraDir = mkdtempSync(joinPath(tmpdir(), 'hub-e2e-'));
        const extraCatalog = joinPath(extraDir, 'extra.yaml');
        writeFileSync(
            extraCatalog,
            `version: 1
decisions:
  triage_priority:
    type: score
    maker: scorer
    criteria:
      - Routine
      - Urgent
    fallback: 0
`,
        );

        const hub = await createDecisionHub({
            builtins: false,
            makers: {
                typesafe: () => createDecisionMaker({ driver: typesafe }),
                'laya-local': () => createDecisionMaker({ driver: laya }),
                scorer: () => createDecisionMaker({ driver: scorer }),
            },
            catalogs: [EXAMPLES_PATH, extraCatalog],
            now: () => 0,
        });

        expect(hub.list().map((d) => d.id)).toEqual([
            'category',
            'bug_severity',
            'refund_requested',
            'triage_priority',
        ]);
        const routed = await decideAndRecord('createDecisionHub: choice', hub, 'category', { instructions: 'crash' });
        expect(routed).toMatchObject({ value: 'bug_report', reason: 'accepted', maker: 'typesafe' });
        const scored = await decideAndRecord('createDecisionHub: score', hub, 'triage_priority', { instructions: 'x' });
        expect(scored).toMatchObject({ value: 1, reason: 'accepted', maker: 'scorer' });
        expect(singleRequest(scorer).questions.triage_priority).toMatchObject({
            kind: 'score',
            rubric: ['Routine', 'Urgent'],
        });
    });

    test('a bad catalog path rejects; no partially built hub is returned', async () => {
        const missingPath = joinPath(import.meta.dir, 'fixtures', 'valid', 'nope.yaml');
        await expect(
            createDecisionHub({
                builtins: false,
                makers: { typesafe: () => createDecisionMaker({ driver: new ScriptedDriver('typesafe') }) },
                catalogs: [missingPath],
            }),
        ).rejects.toThrow(DecisionCatalogError);

        // Second file bad: the first loads, the failure still rejects the whole call.
        await expect(
            createDecisionHub({
                builtins: false,
                makers: { typesafe: () => createDecisionMaker({ driver: new ScriptedDriver('typesafe') }) },
                catalogs: [EXAMPLES_PATH, missingPath],
            }),
        ).rejects.toThrow(DecisionCatalogError);
    });
});

describe('review-sensitivity additions — default floor and discovery purity', () => {
    test('applies the package-default floor 0.7 when neither decision nor defaults declare minConfidence', async () => {
        const driver = new ScriptedDriver('typesafe');
        const hub = makeHub([driver]);
        await loadInline(
            hub,
            `version: 1
decisions:
  bare:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        driver.respond = () => choiceAnswer('bare', 'a', 0.65, ['a', 'b']);
        const result = await hub.decide('bare');
        expect(result.reason).toBe('low-confidence');
        expect(result.source).toBe('default');
        expect(result.value).toBe('a');
    });

    test('list() and describe() never run a maker factory', async () => {
        let factoryRuns = 0;
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('counted', () => {
            factoryRuns += 1;
            return createDecisionMaker({ driver: new ScriptedDriver('counted') });
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'counted', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  probed:
    type: choice
    maker: counted
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        expect(hub.list()).toHaveLength(1);
        expect(hub.describe('probed').maker).toBe('counted');
        expect(factoryRuns).toBe(0);
    });
});

describe('DecisionHub.decide — directly registered makers are validated at the hub boundary (AC1/AC2/AC3)', () => {
    const choiceAnswerFor = (overrides: Partial<ChoiceAnswer<string>> = {}): Record<string, Answer> => ({
        pick: {
            kind: 'choice',
            label: 'alpha',
            confidence: 0.9,
            probabilities: { alpha: 0.9, beta: 0.1 },
            ...overrides,
        },
    });
    const scoreAnswerFor = (overrides: Partial<ScoreAnswer> = {}): Record<string, Answer> => ({
        grade: {
            kind: 'score',
            score: 1,
            confidence: 0.9,
            legend: { 0: 'Low', 1: 'Mid', 2: 'High' },
            probabilities: { 0: 0.2, 1: 0.7, 2: 0.1 },
            ...overrides,
        },
    });
    const noulAnswerFor = (probability: number): Record<string, Answer> => ({ ship: { kind: 'noul', probability } });

    test('an undeclared label or a NaN confidence is rejected before confidence gating', async () => {
        const { hub, maker } = await directHub();

        // Pre-change this was accepted with source:model — NaN is not less than the floor and
        // nothing else inspected the label or the empty probabilities.
        maker.respond = () => ({
            pick: { kind: 'choice', label: 'gamma', confidence: Number.NaN, probabilities: {} },
        });
        expect(await decideAndRecord('direct: undeclared label + NaN confidence', hub, 'pick', { topic: 'x' })).toEqual(
            {
                id: 'pick',
                type: 'choice',
                value: 'beta',
                confidence: null,
                source: 'default',
                reason: 'error',
                maker: 'custom',
                durationMs: 0,
                error: { name: 'DecisionBackendError', message: 'Invalid decision response: pick' },
            },
        );
        expect(maker.requests).toHaveLength(1);

        maker.respond = () => choiceAnswerFor({ label: 'gamma' }); // well-formed numbers, undeclared label
        expect(await decideAndRecord('direct: undeclared label', hub, 'pick', { topic: 'x' })).toMatchObject({
            value: 'beta',
            confidence: null,
            source: 'default',
            reason: 'error',
            maker: 'custom',
        });
        expect(maker.requests).toHaveLength(2);
    });

    test('non-finite and out-of-range confidence is rejected', async () => {
        const { hub, maker } = await directHub();
        for (const confidence of [Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.5]) {
            maker.respond = () => choiceAnswerFor({ confidence });
            expect(
                await decideAndRecord(`direct: confidence ${String(confidence)}`, hub, 'pick', { topic: 'x' }),
            ).toMatchObject({
                value: 'beta',
                confidence: null,
                source: 'default',
                reason: 'error',
                maker: 'custom',
            });
        }
        expect(maker.requests).toHaveLength(4);
    });

    test('missing, extra and null answer payloads are rejected', async () => {
        const missing = await directHub();
        missing.maker.respond = () => ({});
        expect(await decideAndRecord('direct: missing answer', missing.hub, 'pick', { topic: 'x' })).toMatchObject({
            value: 'beta',
            confidence: null,
            source: 'default',
            reason: 'error',
        });
        expect(missing.maker.requests).toHaveLength(1);

        // Pre-change the hub indexed only the asked id, so a surplus key was silently tolerated.
        const extra = await directHub();
        extra.maker.respond = () => ({ ...choiceAnswerFor(), ghost: { kind: 'noul', probability: 0.9 } });
        expect(await decideAndRecord('direct: extra answer', extra.hub, 'pick', { topic: 'x' })).toMatchObject({
            value: 'beta',
            confidence: null,
            source: 'default',
            reason: 'error',
        });

        const nil = await directHub();
        nil.maker.respond = () => ({ pick: null as unknown as Answer });
        expect(await decideAndRecord('direct: null answer', nil.hub, 'pick', { topic: 'x' })).toMatchObject({
            value: 'beta',
            confidence: null,
            source: 'default',
            reason: 'error',
        });
    });

    test('a wrong answer kind is rejected', async () => {
        const { hub, maker } = await directHub();
        maker.respond = () => ({ pick: { kind: 'noul', probability: 0.9 } });
        expect(await decideAndRecord('direct: wrong kind', hub, 'pick', { topic: 'x' })).toMatchObject({
            type: 'choice',
            value: 'beta',
            confidence: null,
            source: 'default',
            reason: 'error',
        });
        expect(maker.requests).toHaveLength(1);
    });

    test('probability keys, non-finite values and mass outside the tolerance are rejected', async () => {
        const { hub, maker } = await directHub();
        const cases: Array<[string, Record<string, number>]> = [
            ['undeclared key', { alpha: 0.9, gamma: 0.1 }],
            ['missing key', { alpha: 1 }],
            ['non-finite value', { alpha: Number.NaN, beta: 0.1 }],
            ['mass 0.6', { alpha: 0.5, beta: 0.1 }],
            ['out-of-range values', { alpha: 1.5, beta: -0.5 }],
        ];
        for (const [name, probabilities] of cases) {
            maker.respond = () => choiceAnswerFor({ probabilities });
            expect(await decideAndRecord(`direct: probabilities ${name}`, hub, 'pick', { topic: 'x' })).toMatchObject({
                value: 'beta',
                confidence: null,
                source: 'default',
                reason: 'error',
                maker: 'custom',
            });
        }
        expect(maker.requests).toHaveLength(cases.length);

        // Inside the existing 1e-6 tolerance the answer stays accepted: 5e-7 over 1 reads as normalized.
        maker.respond = () => choiceAnswerFor({ probabilities: { alpha: 0.9, beta: 0.1 + 5e-7 } });
        expect(await decideAndRecord('direct: mass inside tolerance', hub, 'pick', { topic: 'x' })).toMatchObject({
            value: 'alpha',
            confidence: 0.9,
            source: 'model',
            reason: 'accepted',
        });
    });

    test('score bounds and legend are validated', async () => {
        const { hub, maker } = await directHub();
        const cases: Array<[string, Partial<ScoreAnswer>]> = [
            ['score above the rubric', { score: 2.5 }],
            ['negative score', { score: -0.5 }],
            ['missing legend level', { legend: { 0: 'Low', 1: 'Mid' } }],
            ['non-JSON legend entry', { legend: { 0: 'Low', 1: 'Mid', 2: undefined as unknown as string } }],
        ];
        for (const [name, overrides] of cases) {
            maker.respond = () => scoreAnswerFor(overrides);
            expect(await decideAndRecord(`direct: score ${name}`, hub, 'grade')).toMatchObject({
                type: 'score',
                value: 1,
                confidence: null,
                source: 'default',
                reason: 'error',
                maker: 'custom',
            });
        }
        expect(maker.requests).toHaveLength(cases.length);
    });

    test('noul probability out of range or non-finite is rejected', async () => {
        const { hub, maker } = await directHub();
        for (const probability of [1.5, -0.5, Number.NaN]) {
            maker.respond = () => noulAnswerFor(probability);
            expect(await decideAndRecord(`direct: noul ${String(probability)}`, hub, 'ship')).toEqual({
                id: 'ship',
                type: 'noul',
                value: false,
                probability: null,
                confidence: null,
                source: 'default',
                reason: 'error',
                maker: 'custom',
                durationMs: 0,
                error: { name: 'DecisionBackendError', message: 'Invalid decision response: ship' },
            });
        }
        expect(maker.requests).toHaveLength(3);
    });

    test('valid direct answers are accepted, including a fractional expected score', async () => {
        const { hub, maker } = await directHub();

        maker.respond = () => choiceAnswerFor();
        expect(await decideAndRecord('direct: valid choice', hub, 'pick', { topic: 'x' })).toEqual({
            id: 'pick',
            type: 'choice',
            value: 'alpha',
            confidence: 0.9,
            source: 'model',
            reason: 'accepted',
            maker: 'custom',
            durationMs: 0,
        });

        maker.respond = () => scoreAnswerFor({ score: 1.5 }); // the validator tolerates a fractional expected score
        expect(await decideAndRecord('direct: valid fractional score', hub, 'grade')).toEqual({
            id: 'grade',
            type: 'score',
            value: 1.5,
            confidence: 0.9,
            source: 'model',
            reason: 'accepted',
            maker: 'custom',
            durationMs: 0,
        });

        maker.respond = () => noulAnswerFor(0.9);
        expect(await decideAndRecord('direct: valid noul', hub, 'ship')).toEqual({
            id: 'ship',
            type: 'noul',
            value: true,
            probability: 0.9,
            confidence: 0.9,
            source: 'model',
            reason: 'accepted',
            maker: 'custom',
            durationMs: 0,
        });
        expect(maker.requests).toHaveLength(3);
    });

    test('caller errors still throw before any ask', async () => {
        const { hub, maker } = await directHub();
        expect(await failureOf(hub.decide('nope'))).toBeInstanceOf(UnknownDecisionError);
        expect(await failureOf(hub.decide('pick', {}))).toBeInstanceOf(DecisionInputError);
        expect(await failureOf(hub.decide('pick', { topic: 'x' }, { maker: 'nope' }))).toBeInstanceOf(
            UnknownDecisionMakerError,
        );
        expect(maker.requests).toHaveLength(0);
    });
});

describe('fallback diagnostics (ADR-040) — failure results carry the caught error', () => {
    /** The examples catalog's choice decision and its declared fallback. */
    const CATEGORY_LABELS = ['bug_report', 'billing', 'feature_request', 'account'] as const;

    test('1. a maker factory that throws yields no-backend with the error name', async () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('broken', () => {
            throw new DecisionConfigError('LAYA_WORKER_SCRIPT missing', 'LAYA_WORKER_SCRIPT');
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'broken', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  only:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
`,
        );
        const result = await decideAndRecord('diagnostics: factory throws', hub, 'only');
        expect(result.reason).toBe('no-backend');
        expect(result.error).toEqual({ name: 'DecisionConfigError', message: 'LAYA_WORKER_SCRIPT missing' });
        expect(Object.keys(result.error ?? {})).toEqual(['name', 'message']);
    });

    test('2. a timeout keeps its class name and message', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => {
            throw new DecisionTimeoutError('fm timed out after 30000ms', 30000);
        };
        const result = await decideAndRecord('diagnostics: timeout', hub, 'category', { instructions: 'x' });
        expect(result).toMatchObject({
            reason: 'timeout',
            error: { name: 'DecisionTimeoutError', message: 'fm timed out after 30000ms' },
        });
    });

    test('3. a plain Error is reported by its own name', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => {
            throw new Error('boom');
        };
        const result = await decideAndRecord('diagnostics: plain error', hub, 'category', { instructions: 'x' });
        expect(result).toMatchObject({ reason: 'error', error: { name: 'Error', message: 'boom' } });
    });

    test('4. a non-Error throw becomes NonError', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => {
            throw 'boom';
        };
        const result = await decideAndRecord('diagnostics: non-error throw', hub, 'category', { instructions: 'x' });
        expect(result).toMatchObject({ reason: 'error', error: { name: 'NonError', message: 'boom' } });
    });

    test('5. an invalid answer carries the validator error', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => ({
            category: {
                kind: 'choice',
                label: 'billing',
                confidence: 0.5,
                // Mass 0.4: validateAnswers rejects the distribution.
                probabilities: { bug_report: 0.2, billing: 0.2, feature_request: 0, account: 0 },
            },
        });
        const result = await decideAndRecord('diagnostics: invalid answer', hub, 'category', { instructions: 'x' });
        expect(result.reason).toBe('error');
        expect(result.error?.name).toBe('DecisionBackendError');
        expect(result.error?.message).toContain('Invalid decision response');
    });

    test('6. an answer of the wrong kind fails through the hub validator', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => ({
            something_else: { kind: 'choice', label: 'a', confidence: 1, probabilities: { a: 1 } },
        });
        // `validateAnswers` rejects the name mismatch before the hub's own defensive
        // `answer === undefined || kind !== type` branch can synthesize an error, so the
        // reachable contract is "an error reason always carries a DecisionBackendError".
        const result = await decideAndRecord('diagnostics: missing answer', hub, 'category', { instructions: 'x' });
        expect(result.reason).toBe('error');
        expect(result.error).toEqual({
            name: 'DecisionBackendError',
            message: 'Invalid decision response: answer names do not match questions',
        });
    });

    test('7. a long message is truncated to the documented maximum', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => {
            throw new Error('x'.repeat(2000));
        };
        const result = await decideAndRecord('diagnostics: long message', hub, 'category', { instructions: 'x' });
        expect(result.error?.message).toHaveLength(500);
        expect(result.error?.message).toBe('x'.repeat(500));
    });

    test('8. accepted and low-confidence results never carry an error', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () => choiceAnswer('category', 'billing', 0.9, CATEGORY_LABELS);
        const accepted = await decideAndRecord('diagnostics: accepted has no error', hub, 'category', {
            instructions: 'x',
        });
        expect(accepted.reason).toBe('accepted');
        expect('error' in accepted).toBe(false);

        typesafe.respond = () => choiceAnswer('category', 'billing', 0.5, CATEGORY_LABELS);
        const weak = await decideAndRecord('diagnostics: low-confidence has no error', hub, 'category', {
            instructions: 'x',
        });
        expect(weak.reason).toBe('low-confidence');
        expect('error' in weak).toBe(false);
    });
});

describe('maker fallback chains (ADR-040)', () => {
    /** A decision whose maker is `[first, second]`, over scripted drivers with factory spies. */
    async function chainHub(
        first: ScriptedDriver,
        second: ScriptedDriver,
        options: { maker?: string | readonly string[] } = {},
    ): Promise<{ hub: DecisionHub; builds: Record<string, number> }> {
        const builds: Record<string, number> = { [first.name]: 0, [second.name]: 0 };
        const registry = new DecisionMakerRegistry({ builtins: false });
        for (const driver of [first, second]) {
            registry.register(driver.name, () => {
                builds[driver.name] = (builds[driver.name] ?? 0) + 1;
                return createDecisionMaker({ driver });
            });
        }
        const hub = new DecisionHub({ registry, defaultMaker: first.name, now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  route_chain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: ${JSON.stringify(options.maker ?? [first.name, second.name])}
`,
        );
        return { hub, builds };
    }

    test('1. a chain advances past a maker whose factory throws', async () => {
        const second = new ScriptedDriver('typesafe');
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('fm-local', () => {
            throw new DecisionConfigError('worker script missing', 'LAYA_WORKER_SCRIPT');
        });
        registry.register('typesafe', () => createDecisionMaker({ driver: second }));
        const hub = new DecisionHub({ registry, defaultMaker: 'typesafe', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  route_chain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: [fm-local, typesafe]
`,
        );
        second.respond = () => choiceAnswer('route_chain', 'b', 1, ['a', 'b']);

        const result = await decideAndRecord('chain: first factory throws', hub, 'route_chain');
        expect(result).toMatchObject({ reason: 'accepted', maker: 'typesafe', value: 'b', source: 'model' });
        expect(result.attempts).toEqual([
            {
                maker: 'fm-local',
                reason: 'no-backend',
                durationMs: 0,
                error: { name: 'DecisionConfigError', message: 'worker script missing' },
            },
            { maker: 'typesafe', reason: 'accepted', durationMs: 0 },
        ]);
    });

    test('2. low confidence does not advance the chain', async () => {
        const first = new ScriptedDriver('fm-local');
        const second = new ScriptedDriver('typesafe');
        const { hub, builds } = await chainHub(first, second);
        first.respond = () => choiceAnswer('route_chain', 'a', 0.5, ['a', 'b']);

        const result = await decideAndRecord('chain: low confidence stops', hub, 'route_chain');
        expect(result).toMatchObject({ reason: 'low-confidence', maker: 'fm-local', source: 'default' });
        expect(result.attempts).toBeUndefined();
        expect(builds.typesafe).toBe(0); // the second maker's factory never ran
        expect(second.requests).toHaveLength(0);
    });

    test('3. an exhausted chain returns the declared fallback with the last failure', async () => {
        const first = new ScriptedDriver('a');
        const second = new ScriptedDriver('b');
        const { hub } = await chainHub(first, second);
        first.respond = () => {
            throw new DecisionBackendError('a is down', undefined);
        };
        second.respond = () => {
            throw new DecisionBackendError('b is down', undefined);
        };

        const result = await decideAndRecord('chain: exhausted', hub, 'route_chain');
        expect(result).toMatchObject({
            reason: 'error',
            maker: 'b',
            value: 'a',
            source: 'default',
            error: { name: 'DecisionBackendError', message: 'b is down' },
        });
        expect(result.attempts?.map((entry) => [entry.maker, entry.reason])).toEqual([
            ['a', 'error'],
            ['b', 'error'],
        ]);
    });

    test('4. a timeout then an invalid answer still advances and reports the last failure', async () => {
        const first = new ScriptedDriver('a');
        const second = new ScriptedDriver('b');
        const { hub } = await chainHub(first, second);
        first.respond = () => {
            throw new DecisionTimeoutError('a timed out', 1000);
        };
        second.respond = () => ({ route_chain: { kind: 'choice', label: 'a', confidence: 1, probabilities: {} } });

        const result = await decideAndRecord('chain: timeout then invalid', hub, 'route_chain');
        expect(result).toMatchObject({ reason: 'error', maker: 'b', source: 'default' });
        expect(result.error?.name).toBe('DecisionBackendError');
        expect(result.attempts?.map((entry) => entry.reason)).toEqual(['timeout', 'error']);
    });

    test('5. a single-name decision is byte-identical: no attempts key', async () => {
        const { hub, typesafe } = await examplesHub();
        typesafe.respond = () =>
            choiceAnswer('category', 'billing', 0.9, ['bug_report', 'billing', 'feature_request', 'account']);
        const result = await decideAndRecord('chain: single name unchanged', hub, 'category', { instructions: 'x' });
        expect('attempts' in result).toBe(false);
        expect(result.maker).toBe('typesafe');
    });

    test('6. a catalog chain naming an unregistered maker is rejected at load', async () => {
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('fm-local', () => createDecisionMaker({ driver: new ScriptedDriver('fm-local') }));
        const hub = new DecisionHub({ registry, defaultMaker: 'fm-local', now: () => 0 });
        const catalog = await parseDecisionCatalog(
            `version: 1
decisions:
  route_chain:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: [fm-local, nope]
`,
            'chain.yaml',
        );
        expect(() => hub.load(catalog)).toThrow(DecisionCatalogError);
        expect(() => hub.load(catalog)).toThrow(/nope/);
        expect(hub.list()).toHaveLength(0);
    });

    test('9. a per-call chain is validated before any ask', async () => {
        const { hub, typesafe } = await examplesHub();
        await expect(
            hub.decide('category', { instructions: 'x' }, { maker: ['typesafe', 'nope'] }),
        ).rejects.toBeInstanceOf(UnknownDecisionMakerError);
        await expect(hub.decide('category', { instructions: 'x' }, { maker: [] })).rejects.toBeInstanceOf(
            UnknownDecisionMakerError,
        );
        await expect(
            hub.decide('category', { instructions: 'x' }, { maker: ['typesafe', 'typesafe'] }),
        ).rejects.toBeInstanceOf(UnknownDecisionMakerError);
        expect(typesafe.requests).toHaveLength(0);
    });

    test('10. describe reports the chain with the first name as maker', async () => {
        const { hub } = await chainHub(new ScriptedDriver('fm-local'), new ScriptedDriver('typesafe'));
        const descriptor = hub.describe('route_chain');
        expect(descriptor.maker).toBe('fm-local');
        expect(descriptor.makers).toEqual(['fm-local', 'typesafe']);

        const single = await examplesHub();
        expect(single.hub.describe('category').makers).toEqual(['typesafe']);
    });
});

describe('shadow maker (ADR-040) — observed, never served', () => {
    /** A hub whose single decision shadows `shadow` and is served by `primary`, whose factory may throw. */
    async function shadowHub(
        primary: ScriptedDriver,
        shadow: ScriptedDriver,
        options: { shadow?: string; primaryFails?: boolean } = {},
    ): Promise<{ hub: DecisionHub; builds: Record<string, number> }> {
        const builds: Record<string, number> = { [primary.name]: 0, [shadow.name]: 0 };
        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register(primary.name, () => {
            builds[primary.name] = (builds[primary.name] ?? 0) + 1;
            return createDecisionMaker({ driver: primary });
        });
        registry.register(shadow.name, () => {
            builds[shadow.name] = (builds[shadow.name] ?? 0) + 1;
            if (options.primaryFails === true && shadow.name === 'broken') {
                throw new DecisionConfigError('shadow backend missing', 'SHADOW');
            }
            return createDecisionMaker({ driver: shadow });
        });
        const hub = new DecisionHub({ registry, defaultMaker: primary.name, now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  route_shadow:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: ${primary.name}
    shadow: ${options.shadow ?? shadow.name}
`,
        );
        return { hub, builds };
    }

    test('1. the served answer is the primary’s, the shadow’s own value rides beside it', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);
        shadow.respond = () => choiceAnswer('route_shadow', 'b', 0.8, ['a', 'b']);

        const result = await decideAndRecord('shadow: accepted beside accepted', hub, 'route_shadow');
        expect(result).toMatchObject({ value: 'a', maker: 'typesafe', source: 'model', reason: 'accepted' });
        expect(result.shadow).toEqual({
            maker: 'laya-local',
            value: 'b',
            confidence: 0.8,
            reason: 'accepted',
            durationMs: 0,
        });
    });

    test('2. a shadow whose factory throws reports no-backend and changes nothing served', async () => {
        const primary = new ScriptedDriver('typesafe');
        const broken = new ScriptedDriver('broken');
        const { hub } = await shadowHub(primary, broken, { shadow: 'broken', primaryFails: true });
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);

        const result = await decideAndRecord('shadow: factory throws', hub, 'route_shadow');
        expect(result).toMatchObject({ value: 'a', maker: 'typesafe', reason: 'accepted' });
        expect(result.shadow).toMatchObject({
            maker: 'broken',
            reason: 'no-backend',
            confidence: null,
            error: { name: 'DecisionConfigError', message: 'shadow backend missing' },
        });
        expect(result.shadow?.value).toBeUndefined();
    });

    test('3. a low-confidence shadow keeps its value', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);
        shadow.respond = () => choiceAnswer('route_shadow', 'b', 0.5, ['a', 'b']);

        const result = await decideAndRecord('shadow: low confidence', hub, 'route_shadow');
        expect(result.shadow).toMatchObject({ reason: 'low-confidence', value: 'b', confidence: 0.5 });
    });

    test('4. a shadow backend failure carries no value', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);
        shadow.respond = () => {
            throw new DecisionBackendError('shadow is down', undefined);
        };

        const result = await decideAndRecord('shadow: backend error', hub, 'route_shadow');
        expect(result.shadow).toMatchObject({
            reason: 'error',
            error: { name: 'DecisionBackendError', message: 'shadow is down' },
        });
        expect(result.shadow?.value).toBeUndefined();
    });

    test('5. a primary that falls back is still the served result', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => {
            throw new DecisionBackendError('primary is down', undefined);
        };
        shadow.respond = () => choiceAnswer('route_shadow', 'b', 1, ['a', 'b']);

        const result = await decideAndRecord('shadow: primary falls back', hub, 'route_shadow');
        expect(result).toMatchObject({ value: 'a', reason: 'error', maker: 'typesafe', source: 'default' });
        expect(result.shadow).toMatchObject({ maker: 'laya-local', reason: 'accepted', value: 'b' });
    });

    test('6. both makers receive the identical request object', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);
        shadow.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);

        await hub.decide('route_shadow');
        expect(primary.requests).toHaveLength(1);
        expect(shadow.requests).toHaveLength(1);
        expect(shadow.requests[0]).toBe(primary.requests[0] as AskRequest);
    });

    test('7. an unregistered shadow is a caller error before any ask', async () => {
        const primary = new ScriptedDriver('typesafe');
        const shadow = new ScriptedDriver('laya-local');
        const { hub } = await shadowHub(primary, shadow);
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);

        const registry = new DecisionMakerRegistry({ builtins: false });
        registry.register('typesafe', () => createDecisionMaker({ driver: primary }));
        const strict = new DecisionHub({ registry, defaultMaker: 'typesafe', now: () => 0 });
        const catalog = await parseDecisionCatalog(
            `version: 1
decisions:
  ghost_shadow:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    shadow: nope
`,
            'shadow.yaml',
        );
        expect(() => strict.load(catalog)).toThrow(DecisionCatalogError);
        expect(() => strict.load(catalog)).toThrow(/shadow 'nope'/);

        await expect(hub.decide('route_shadow', {}, { shadow: 'nope' })).rejects.toBeInstanceOf(
            UnknownDecisionMakerError,
        );
        expect(primary.requests).toHaveLength(0);
        expect(shadow.requests).toHaveLength(0);
    });

    test('8. a per-call shadow wins over the decision’s shadow', async () => {
        const primary = new ScriptedDriver('typesafe');
        const configured = new ScriptedDriver('laya-local');
        const override = new ScriptedDriver('fm-local');
        const { hub } = await shadowHub(primary, configured);
        // Register the override on the same registry the hub already holds.
        hub.registry.register('fm-local', () => createDecisionMaker({ driver: override }));
        primary.respond = () => choiceAnswer('route_shadow', 'a', 1, ['a', 'b']);
        override.respond = () => choiceAnswer('route_shadow', 'b', 1, ['a', 'b']);

        const result = await decideAndRecord(
            'shadow: per-call override',
            hub,
            'route_shadow',
            {},
            {
                shadow: 'fm-local',
            },
        );
        expect(result.shadow).toMatchObject({ maker: 'fm-local', value: 'b' });
        expect(configured.requests).toHaveLength(0);
    });
});

describe('built-in providers — local fallbacks (tasks 0123/0125/0126)', () => {
    test('a [laya-local, llm-agent] chain records no-backend for laya-local and advances', async () => {
        // The real built-in registry: laya-local has no agent, llm-agent is stubbed at its provider
        // seam so the chain advances without an installed coding agent.
        const registry = new DecisionMakerRegistry({
            builtins: {
                env: {},
                providerOptions: {
                    'llm-agent': {
                        agent: 'claude',
                        samples: 1,
                        runner: {
                            runPromptCommand: async () => ({
                                exitCode: 0,
                                stdout: '{"route":"b"}',
                                stderr: '',
                                durationMs: 0,
                            }),
                        },
                        detector: {
                            detectOne: async (agent: string) => ({
                                name: agent,
                                installed: true,
                                version: '1.0.0',
                                channels: [],
                                error: null,
                            }),
                        },
                    },
                },
            },
        });
        const hub = new DecisionHub({ registry, defaultMaker: 'laya-local', now: () => 0 });
        await loadInline(
            hub,
            `version: 1
decisions:
  route:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: [laya-local, llm-agent]
`,
        );

        const result = await hub.decide('route', {});
        expect(result).toMatchObject({ reason: 'accepted', maker: 'llm-agent', value: 'b', source: 'model' });
        expect(result.attempts?.[0]).toMatchObject({ maker: 'laya-local', reason: 'no-backend' });
    });
});

describe('kev-local fallback chain (task 0126 R6)', () => {
    /** A registry whose kev-local cannot connect and whose llm-agent is stubbed at its seam. */
    function kevChainRegistry(llmAgent: { stdout?: string; fail?: boolean }): DecisionMakerRegistry {
        const refused = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
        return new DecisionMakerRegistry({
            builtins: {
                env: {},
                providerOptions: {
                    'kev-local': { fetch: refused },
                    'llm-agent': {
                        agent: 'claude',
                        samples: 1,
                        runner: {
                            runPromptCommand: async () => {
                                if (llmAgent.fail) throw new Error('agent not installed');
                                return {
                                    exitCode: 0,
                                    stdout: llmAgent.stdout ?? '{"route":"b"}',
                                    stderr: '',
                                    durationMs: 0,
                                };
                            },
                        },
                        detector: {
                            detectOne: async (agent: string) => ({
                                name: agent,
                                installed: !llmAgent.fail,
                                version: llmAgent.fail ? null : '1.0.0',
                                channels: [],
                                error: llmAgent.fail ? 'not installed' : null,
                            }),
                        },
                    },
                },
            },
        });
    }

    const CHAIN = `version: 1
decisions:
  route:
    type: choice
    criteria: { a: First, b: Second }
    fallback: a
    maker: [kev-local, llm-agent]
`;

    test('kev refused + llm-agent unavailable records both attempts and returns the fallback', async () => {
        const hub = new DecisionHub({
            registry: kevChainRegistry({ fail: true }),
            defaultMaker: 'kev-local',
            now: () => 0,
        });
        await loadInline(hub, CHAIN);

        const result = await hub.decide('route', {});
        expect(result).toMatchObject({ source: 'default', value: 'a' });
        // The result carries the last attempt's reason; the refused kev attempt is recorded below.
        expect(result.reason).toBe('error');
        expect(result.attempts?.map((attempt) => attempt.maker)).toEqual(['kev-local', 'llm-agent']);
        // A refused connection is classified as no-backend, not as a failed request.
        expect(result.attempts?.[0]?.reason).toBe('no-backend');
        // llm-agent fails inside ask (no installed agent), which is a request failure, not a missing backend.
        expect(result.attempts?.[1]?.reason).toBe('error');
    });

    test('kev refused + llm-agent answering returns the llm-agent answer', async () => {
        const hub = new DecisionHub({ registry: kevChainRegistry({}), defaultMaker: 'kev-local', now: () => 0 });
        await loadInline(hub, CHAIN);

        const result = await hub.decide('route', {});
        expect(result).toMatchObject({ reason: 'accepted', maker: 'llm-agent', value: 'b', source: 'model' });
    });
});
