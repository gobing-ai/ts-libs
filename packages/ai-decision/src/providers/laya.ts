/**
 * The local Laya provider (ADR-044) — a structural port over a caller-loaded `laya-ts` agent.
 * `laya-ts` is unpublished and its HF repo ships no ONNX weights, so no dependency is taken: the
 * caller loads the agent itself and passes it in, and this file only translates between the neutral
 * decision contract and the laya-ts shapes.
 *
 * The question and answer mappings moved here from the retired `laya-mlx` package, which had been
 * validated against the same field names. The MLX clients are not ported: the predictor seam is the
 * caller's.
 */

import { DecisionBackendError, DecisionConfigError, DecisionRequestError } from '../contract/errors';
import type { Answer, DecisionProvider, DecisionState, Desc, Question } from '../contract/types';
import { validateAnswers, validateQuestions } from '../contract/validation';

/** One question in the laya-ts shape (`agent.ts:211+` at v0.5.12). */
export type LayaQuestionDef = {
    type: 'choice' | 'score' | 'noul';
    instructions: string;
    criteria?: Record<string, Desc> | string[] | { true?: Desc; false?: Desc };
};

/**
 * One answer in the laya-ts `SystemAnswer` union (`agent.ts:46-115` at v0.5.12). Only the fields the
 * mapping reads are declared, so a real laya-ts object (which carries extra fields such as
 * `action.act_probability`) is assignable.
 */
export type LayaAnswer =
    | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
    | {
          type: 'score';
          score: number;
          legend?: Record<string, Desc>;
          probabilities: Record<string, number>;
          confidence: number;
      }
    | { type: 'noul'; noul: number; confidence?: number };

/** The one `predict` result shape the provider reads. */
export interface LayaSystemOneResult {
    model?: string;
    answers: Record<string, LayaAnswer>;
}

/**
 * The predictor seam: a loaded `laya-ts` `Agent` or `Router` satisfies it structurally. `predict`
 * takes the decision state (already reduced to laya's string form) and the question map.
 */
export interface LayaPredictor {
    predict(state: string, questions: Record<string, LayaQuestionDef>): Promise<LayaSystemOneResult>;
}

/** Construction options for {@link createLayaProvider}. */
export interface LayaProviderOptions {
    /** A loaded laya-ts agent. The provider never constructs or disposes it. */
    agent: LayaPredictor;
}

const DEFAULT_INSTRUCTIONS = {
    choice: 'Select the best matching option.',
    score: 'Evaluate according to the rubric.',
    noul: 'Evaluate whether the proposition is true.',
} as const;

/** Format a {@link Desc} field into laya's string instructions value. */
function formatDesc(desc: Desc | undefined, fallback = ''): string {
    if (typeof desc === 'string') return desc.trim().length > 0 ? desc : fallback;
    if (desc === null || desc === undefined) return fallback;
    return JSON.stringify(desc);
}

/** Rescale a distribution to sum to 1.0 when rounding error exceeds 1e-6; otherwise pass through. */
function normalizeDistribution<K extends string | number>(probs: Record<K, number>): Record<K, number> {
    const entries = Object.entries(probs) as [K, number][];
    const sum = entries.reduce<number>((s, [, p]) => s + (typeof p === 'number' && Number.isFinite(p) ? p : 0), 0);
    if (sum <= 0 || Math.abs(sum - 1) <= 1e-6) {
        return probs;
    }
    const result = {} as Record<K, number>;
    for (const [k, p] of entries) {
        result[k] = p / sum;
    }
    return result;
}

/** Convert a neutral {@link Question} into the laya-ts question shape (R2). */
export function toLayaQuestion(question: Question): LayaQuestionDef {
    switch (question.kind) {
        case 'choice':
            return {
                type: 'choice',
                instructions: formatDesc(question.prompt, DEFAULT_INSTRUCTIONS.choice),
                criteria: question.labels,
            };
        case 'score':
            return {
                type: 'score',
                instructions: formatDesc(question.prompt, DEFAULT_INSTRUCTIONS.score),
                // Score criteria is a non-empty list of descriptions, never a map (laya-ts checkQuestion).
                criteria: question.rubric.map((r) => formatDesc(r, 'Level')),
            };
        case 'noul': {
            const outcomes =
                question.yes === undefined && question.no === undefined
                    ? undefined
                    : { true: question.yes ?? null, false: question.no ?? null };
            return {
                type: 'noul',
                instructions: formatDesc(question.prompt, DEFAULT_INSTRUCTIONS.noul),
                ...(outcomes !== undefined ? { criteria: outcomes } : {}),
            };
        }
    }
}

/**
 * Map one laya-ts answer onto the neutral {@link Answer} union (R3). The laya `noul.confidence` and
 * `action.act_probability` are dropped deliberately: `NoulAnswer` carries a bare probability.
 */
export function mapLayaAnswer(question: Question, rawAnswer: unknown): Answer {
    if (!rawAnswer || typeof rawAnswer !== 'object' || Array.isArray(rawAnswer)) {
        throw new DecisionBackendError('laya agent returned invalid answer: expected object', undefined);
    }
    const raw = rawAnswer as Record<string, unknown>;
    if (raw.type !== question.kind) {
        throw new DecisionBackendError(
            `laya agent returned an answer of type '${String(raw.type)}' for a '${question.kind}' question`,
            undefined,
        );
    }
    switch (question.kind) {
        case 'choice': {
            const label = raw.choice;
            if (typeof label !== 'string' || label.length === 0) {
                throw new DecisionBackendError('laya agent returned invalid choice answer: missing label', undefined);
            }
            const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0;
            const probabilities = normalizeDistribution((raw.probabilities ?? {}) as Record<string, number>);
            return { kind: 'choice', label, confidence, probabilities };
        }
        case 'score': {
            const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0;
            const normalizedLegend: Record<number, Desc> = {};
            const rawLegend = raw.legend as Record<string | number, Desc> | undefined;
            if (rawLegend) {
                for (const [k, v] of Object.entries(rawLegend)) {
                    normalizedLegend[Number(k)] = v;
                }
            }
            const normalizedProbs: Record<number, number> = {};
            for (const [k, v] of Object.entries((raw.probabilities ?? {}) as Record<string | number, number>)) {
                normalizedProbs[Number(k)] = v;
            }
            // laya reports score as the probability-weighted expectation (e.g. 1.8451); the neutral
            // contract is the 0-indexed rubric category, so the probabilities win when present.
            const probEntries = Object.entries(normalizedProbs);
            let score: number;
            if (probEntries.length > 0) {
                score = Number(probEntries.reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0]);
            } else if (typeof raw.score === 'number' && Number.isFinite(raw.score)) {
                score = Math.round(raw.score);
            } else {
                throw new DecisionBackendError(
                    'laya agent returned invalid score answer: no score or probabilities',
                    undefined,
                );
            }
            return {
                kind: 'score',
                score,
                confidence,
                legend: rawLegend
                    ? normalizedLegend
                    : Object.fromEntries(question.rubric.map((desc, idx) => [idx, desc])),
                probabilities: normalizeDistribution(normalizedProbs),
            };
        }
        case 'noul': {
            const probability = raw.noul;
            if (typeof probability !== 'number' || !Number.isFinite(probability)) {
                throw new DecisionBackendError(
                    'laya agent returned invalid noul answer: missing probability',
                    undefined,
                );
            }
            return { kind: 'noul', probability };
        }
    }
}

/**
 * Build the `laya-local` provider over a caller-supplied agent (R1). The agent is validated at
 * construction, so a missing or unusable one fails before any request; the provider never calls
 * `dispose` on it because it does not own it.
 */
export function createLayaProvider(options: LayaProviderOptions): DecisionProvider {
    const agent = options?.agent as unknown;
    if (agent === null || typeof agent !== 'object' || typeof (agent as LayaPredictor).predict !== 'function') {
        throw new DecisionConfigError(
            "The 'laya-local' provider requires { agent } — a loaded laya-ts agent exposing predict().",
            'agent',
        );
    }
    const predictor = agent as LayaPredictor;

    async function askWithResult(req: {
        state: DecisionState;
        questions: Record<string, Question>;
    }): Promise<{ answers: Record<string, Answer>; servedModel?: string }> {
        try {
            validateQuestions(req.questions);
        } catch {
            throw new DecisionRequestError('Invalid decision questions', undefined, undefined);
        }
        const questions = Object.fromEntries(
            Object.entries(req.questions).map(([name, question]) => [name, toLayaQuestion(question)]),
        );
        // `null` state is the neutral "no state" and reaches laya as ''; structured state is JSON.
        const state =
            typeof req.state === 'string'
                ? req.state
                : req.state === null || req.state === undefined
                  ? ''
                  : JSON.stringify(req.state);

        let result: LayaSystemOneResult;
        try {
            result = await predictor.predict(state, questions);
        } catch (cause) {
            throw new DecisionBackendError(
                `laya agent predict() failed: ${cause instanceof Error ? cause.message : String(cause)}`,
                undefined,
                { cause },
            );
        }
        if (
            result === null ||
            typeof result !== 'object' ||
            result.answers === null ||
            typeof result.answers !== 'object'
        ) {
            throw new DecisionBackendError('laya agent returned no answers object', undefined);
        }

        const answers: Record<string, Answer> = {};
        for (const [name, question] of Object.entries(req.questions)) {
            const raw = (result.answers as Record<string, unknown>)[name];
            if (raw === undefined) {
                throw new DecisionBackendError(`laya agent returned no answer for '${name}'`, undefined);
            }
            answers[name] = mapLayaAnswer(question, raw);
        }
        validateAnswers(req.questions, answers);
        return typeof result.model === 'string' && result.model.length > 0
            ? { answers, servedModel: result.model }
            : { answers };
    }

    return {
        name: 'laya-local',
        async ask(req) {
            return (await askWithResult(req)).answers;
        },
        async askWithMeta(req) {
            return await askWithResult(req);
        },
    };
}
