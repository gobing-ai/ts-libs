/**
 * The public decision surface — the only type callers see. `choice`, `score`,
 * and `noul` are implemented once, here, as `ask()` with a single-entry
 * question map; providers implement `ask` and nothing else, so the sugar can
 * never drift from the batch path. This file imports no SDK.
 */
import { DecisionConfigError } from './errors';
import type {
    AnswersFor,
    ChoiceAnswer,
    DecisionProvider,
    DecisionState,
    Desc,
    NoulAnswer,
    Question,
    ScoreAnswer,
} from './types';
import { q } from './types';
import { validateAnswers, validateQuestions } from './validation';

/** Public decision surface: batch `ask` plus the three single-question sugar methods. */
export interface DecisionMaker {
    /** Name of the backing provider (e.g. `"typesafe"`, or a custom provider's name). */
    readonly driver: string;
    /** Evaluate N named questions against one shared state in a single provider request. */
    ask<const Q extends Record<string, Question>>(req: {
        state: DecisionState;
        questions: Q;
        model?: string;
    }): Promise<AnswersFor<Q>>;
    /**
     * `ask` plus the model the provider actually served (P12 R1/R2), or no `servedModel` when the
     * provider cannot report one. Optional: a maker object registered directly need not implement it,
     * and `createDecisionMaker` always does. Validation is identical on both paths.
     */
    askWithMeta?<const Q extends Record<string, Question>>(req: {
        state: DecisionState;
        questions: Q;
        model?: string;
    }): Promise<{ answers: AnswersFor<Q>; servedModel?: string }>;
    /** Pick one label. Sugar over `ask` with exactly one choice question. */
    choice<const L extends string>(
        state: DecisionState,
        prompt: Desc,
        labels: Record<L, Desc>,
    ): Promise<ChoiceAnswer<L>>;
    /** Score against a rubric. Sugar over `ask` with exactly one score question. */
    score(state: DecisionState, prompt: Desc, rubric: readonly [Desc, Desc, ...Desc[]]): Promise<ScoreAnswer>;
    /** Yes/no judgment. Sugar over `ask` with exactly one noul question. */
    noul(state: DecisionState, prompt?: Desc, outcomes?: { yes?: Desc; no?: Desc }): Promise<NoulAnswer>;
    /**
     * Release the provider's own resources (a warm worker process, a socket, a pool), if it owns any.
     * Optional: a provider that owns nothing omits it. Never constructs a provider just to dispose it,
     * is safe to call more than once, and leaves the maker unusable — build it again instead.
     */
    dispose?(): void | Promise<void>;
}

/** Factory options: the one seam every decision model supplies (ADR-043). */
export interface DecisionMakerOptions {
    /** The provider that answers. */
    provider?: DecisionProvider;
    /** @deprecated Use `provider`; kept as a synonym so existing callers keep type-checking. */
    driver?: DecisionProvider;
}

/**
 * A maker built by {@link createDecisionMaker}: the optional meta seam is always implemented, so a
 * caller that wants the served model calls it without a presence check. A maker object registered
 * directly (a test double, a foreign implementation) keeps the optional shape.
 */
export type DecisionMakerWithMeta = DecisionMaker & {
    askWithMeta: NonNullable<DecisionMaker['askWithMeta']>;
};

/**
 * Build a DecisionMaker over one provider. `provider` wins over the deprecated `driver` synonym;
 * supplying neither is a caller mistake and throws before any request (there is no default backend).
 */
export function createDecisionMaker(options: DecisionMakerOptions = {}): DecisionMakerWithMeta {
    const provider = options.provider ?? options.driver;
    if (provider === undefined) {
        throw new DecisionConfigError(
            "createDecisionMaker requires a 'provider' — pass { provider: createTypesafeProvider(...) } or another DecisionProvider.",
            'provider',
        );
    }

    const ask = async <const Q extends Record<string, Question>>(req: {
        state: DecisionState;
        questions: Q;
        model?: string;
    }): Promise<AnswersFor<Q>> => {
        // R3: the questions map reaches the provider untouched — same reference,
        // no reordering, renaming, or dropping.
        validateQuestions(req.questions);
        const answers = await provider.ask(req);
        validateAnswers(req.questions, answers);
        // Runtime validation above establishes each question/answer correspondence.
        return answers as AnswersFor<Q>;
    };

    const askWithMeta = async <const Q extends Record<string, Question>>(req: {
        state: DecisionState;
        questions: Q;
        model?: string;
    }): Promise<{ answers: AnswersFor<Q>; servedModel?: string }> => {
        validateQuestions(req.questions);
        // R2: prefer the provider's meta seam and fall back to plain `ask` — the answer validation
        // below is shared, so a provider that cannot report a model behaves exactly as it does today.
        const meta = provider.askWithMeta ? await provider.askWithMeta(req) : { answers: await provider.ask(req) };
        validateAnswers(req.questions, meta.answers);
        // Runtime validation above establishes each question/answer correspondence.
        const answers = meta.answers as AnswersFor<Q>;
        // Absent, never an explicit undefined: consumers distinguish "no model reported" by absense.
        return meta.servedModel === undefined ? { answers } : { answers, servedModel: meta.servedModel };
    };

    return {
        driver: provider.name,
        dispose: async () => {
            await provider.dispose?.();
        },
        ask,
        askWithMeta,
        // R4/R5: each sugar method is one `ask` with exactly one `q.*` question,
        // unwrapping the single answer — no second provider call, no duplicated
        // request assembly.
        choice: (state, prompt, labels) =>
            ask({ state, questions: { question: q.choice(prompt, labels) } }).then((a) => a.question),
        score: (state, prompt, rubric) =>
            ask({ state, questions: { question: q.score(prompt, rubric) } }).then((a) => a.question),
        noul: (state, prompt, outcomes) =>
            ask({ state, questions: { question: q.noul(prompt, outcomes) } }).then((a) => a.question),
    };
}
