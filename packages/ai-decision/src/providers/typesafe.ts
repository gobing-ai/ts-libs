/**
 * The TypeSafe backend driver — the only decision file that imports
 * `@typesafe-ai/sdk` (0069 pin). Client wiring (R1/R2), neutral⇄SDK question
 * and answer mapping (R4/R5), and the error translation table (R7) live here;
 * everything above this file stays vendor-neutral.
 */

import type {
    NoulQuestion,
    ScoreResponse,
    Question as SdkQuestion,
    ResultFor as SdkResultFor,
    SystemOneResult,
} from '@typesafe-ai/sdk';
import {
    APIConnectionError,
    APIError,
    APITimeoutError,
    AuthenticationError,
    choice,
    PermissionDeniedError,
    RateLimitError,
    score,
    TypeSafeClient,
    TypeSafeError,
} from '@typesafe-ai/sdk';
import {
    DecisionAuthError,
    DecisionBackendError,
    DecisionConfigError,
    DecisionConnectionError,
    DecisionRateLimitError,
    DecisionRequestError,
    DecisionTimeoutError,
} from '../contract/errors';
import type { Answer, DecisionAnswersMeta, DecisionProvider, DecisionState, Desc, Question } from '../contract/types';
import { validateAnswers, validateQuestions } from '../contract/validation';

/** Configuration the caller resolves and forwards to the TypeSafe provider. */
export interface TypesafeProviderOptions {
    apiKey: string;
    model?: string;
    baseURL?: string;
    timeoutMs?: number;
    maxRetries?: number;
    compression?: false;
    fetch?: typeof fetch;
}

/**
 * The TypeSafe driver: it always implements the meta seam, so a caller that wants the served model
 * (the hub, a direct consumer) calls it without a presence check.
 */
export type TypesafeProvider = DecisionProvider & {
    askWithMeta: NonNullable<DecisionProvider['askWithMeta']>;
};

/** @deprecated Use {@link TypesafeProvider}. */
export type TypesafeDriver = TypesafeProvider;

/** @deprecated Use {@link TypesafeProviderOptions}. */
export type TypesafeDriverOptions = TypesafeProviderOptions;

/** Blank, whitespace and C0/DEL control characters cannot survive an HTTP header round-trip. */
function hasControlOrWhitespace(value: string): boolean {
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code <= 0x20 || code === 0x7f) return true;
    }
    return false;
}

/**
 * Build the TypeSafe driver: exactly one `TypeSafeClient` per driver instance
 * (R2), the API key always passed explicitly so the SDK's `TYPESAFE_API_KEY`
 * self-resolution never runs (R1). All transport failures — at construction
 * or at ask time — come back as `DecisionError`s, never SDK classes (R7).
 */
export function createTypesafeProvider(config: TypesafeProviderOptions): TypesafeProvider {
    // Checked locally, like the sibling hosted providers: the SDK sends a blank key as an empty bearer
    // token, so without this the state payload would reach the API before the 403.
    const { apiKey } = config;
    if (typeof apiKey !== 'string' || apiKey.length === 0 || hasControlOrWhitespace(apiKey)) {
        throw new DecisionConfigError(
            'Invalid apiKey: cannot be blank or contain whitespace or control characters',
            'apiKey',
        );
    }
    let client: TypeSafeClient;
    try {
        client = new TypeSafeClient({
            apiKey: config.apiKey,
            // baseURL is forwarded as-is. SDK 0.7.0 still exports no default
            // base-URL constant (`ENV.baseURL` is the env-var NAME, and the
            // documented default `https://api.typesafe.ai` lives only in the
            // config JSDoc), so an omitted baseURL keeps letting the SDK
            // self-resolve `TYPESAFE_BASE_URL` — documented residual for 0073.
            baseURL: config.baseURL,
            defaultModel: config.model,
            timeout: config.timeoutMs,
            compression: config.compression,
            retry: config.maxRetries === undefined ? undefined : { maxRetries: config.maxRetries },
            fetch: streamBackedFetch(config.fetch ?? fetch),
        });
    } catch (err) {
        translateError(err);
    }

    // One request path for both entries: `ask` drops the model, `askWithMeta` reports it. Two
    // copies would let the answer mapping and validation drift apart (P12 R3).
    const askOnce = async ({
        state,
        questions,
        model,
    }: {
        state: DecisionState;
        questions: Record<string, Question>;
        model?: string;
    }): Promise<DecisionAnswersMeta> => {
        validateQuestions(questions);

        // The neutral contract allows `null` state ("no caller context") and the SDK type
        // accepts it, but the wire drops a null field and the API answers 422 "state: Field
        // required" — so every fully parameterless decision used to fall back on this backend.
        // Same null→'' mapping the laya and fm drivers already apply; structured state passes
        // through untouched (the wire accepts an object or array).
        let result: SystemOneResult<Record<string, SdkQuestion>>;
        try {
            const sdkQuestions = Object.fromEntries(
                Object.entries(questions).map(([name, question]) => [name, toSdkQuestion(question)]),
            );
            result = await client.systemOne({ state: state ?? '', questions: sdkQuestions, model });
        } catch (err) {
            translateError(err);
        }

        // R6: the SDK echoes the request's question names, so the mapped
        // record keeps the caller's keys in correspondence. R8/P12 R3: `model` is the model the
        // backend actually served and is surfaced only through `askWithMeta`; `usage` stays
        // unsurfaced.
        if (!result?.answers || typeof result.answers !== 'object' || Array.isArray(result.answers)) {
            throw new DecisionBackendError('Invalid decision response: expected answers map', undefined);
        }
        const answers = Object.fromEntries(
            Object.entries(result.answers).map(([name, answer]) => [name, fromSdkAnswer(answer)]),
        );
        validateAnswers(questions, answers);
        // Absent, not undefined: a backend that reports no model must not look like one reporting nothing.
        return typeof result.model === 'string' && result.model !== ''
            ? { answers, servedModel: result.model }
            : { answers };
    };

    return {
        name: 'typesafe',
        ask: async (req) => (await askOnce(req)).answers,
        askWithMeta: askOnce,
    };
}

/**
 * SDK 0.7.0's `bufferResponse` takes a reader on the original body and releases it, then
 * `parseBody` calls `res.text()`. On Bun, a response whose body is already buffered (as a real
 * fetch reply often is) counts as disturbed after that, so every call threw
 * `TypeError: Body already used`. Re-emitting the bytes as a fresh stream gives the SDK the
 * stream-backed body it expects. The read runs inside the SDK's attempt, so its timeout and abort
 * still apply. ponytail: drop once the SDK stops locking the original body.
 */
function streamBackedFetch(base: typeof fetch): typeof fetch {
    return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const res = await base(input, init);
        if (res.body === null) return res;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                if (bytes.byteLength > 0) controller.enqueue(bytes);
                controller.close();
            },
        });
        return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    }) as typeof fetch;
}

/** Neutral question → SDK wire question (R4). `null` is "undescribed" on the wire. */
function toSdkQuestion(question: Question): SdkQuestion {
    switch (question.kind) {
        case 'choice':
            return choice(question.prompt ?? null, question.labels);
        case 'score':
            return score(question.prompt ?? null, question.rubric);
        case 'noul': {
            const outcomes =
                question.yes === undefined && question.no === undefined
                    ? undefined
                    : { true: question.yes, false: question.no };
            // SDK 0.7.0's `noul()` overloads cannot express an undescribed noul
            // (`instructions` null with no criteria), which the neutral contract allows,
            // so the same object is built directly. The intent type is identical to the
            // builder's, and the wire shape is unchanged for every described case.
            const noulQuestion: NoulQuestion = { type: 'noul', instructions: question.prompt ?? null };
            if (outcomes !== undefined) noulQuestion.criteria = outcomes;
            return noulQuestion;
        }
    }
}

/**
 * Read the rubric legend as the neutral index → description map. The SDK's `ScoreLegend`
 * threads a recursive conditional (`SentContent`) that the compiler cannot resolve once the
 * question map is the neutral union, so the value is handed over here; `validateAnswers`
 * enforces the real shape at runtime.
 */
function legendOf(wire: ScoreResponse): Record<number, Desc> {
    return wire.legend as unknown as Record<number, Desc>;
}

/** SDK wire response → neutral answer (R5). Noul gets no confidence — the wire has none and none is invented. */
function fromSdkAnswer(answer: SdkResultFor<SdkQuestion>): Answer {
    if (!answer || typeof answer !== 'object')
        throw new DecisionBackendError('Invalid decision response: expected answer object', undefined);
    switch (answer.type) {
        case 'choice':
            return {
                kind: 'choice',
                label: answer.choice,
                confidence: answer.confidence,
                probabilities: answer.probabilities,
            };
        case 'score': {
            // SDK 0.7.0 infers `ScoreResponse<ScoreCriteria>` from `ResultFor<Question>` too deeply to
            // instantiate (TS2589), so the branch reads through the non-generic default instead and
            // hands the legend over through a helper. `validateAnswers` checks the values at runtime.
            const wire: ScoreResponse = answer;
            return {
                kind: 'score',
                score: wire.score,
                confidence: wire.confidence,
                legend: legendOf(wire),
                probabilities: wire.probabilities,
            };
        }
        case 'noul':
            return { kind: 'noul', probability: answer.noul };
        default:
            throw new DecisionBackendError('Invalid decision response: unknown answer kind', undefined);
    }
}

/**
 * R7, per the design doc's error table. Ordered subclass-before-base:
 * `APITimeoutError` extends `APIConnectionError`, and the HTTP subclasses
 * extend `APIError`. Rows the table does not name fall to the nearest home:
 * 4xx (`NotFoundError` included) is a `DecisionRequestError`, and any local
 * `TypeSafeError` (empty questions, invalid client config) lands there too
 * with `status: undefined` — so no SDK class ever escapes. Foreign errors are
 * rethrown untouched; they are not this package's to translate.
 */
function translateError(err: unknown): never {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof RateLimitError) {
        throw new DecisionRateLimitError(message, err.status, err.retryAfterMs, { cause: err });
    }
    if (err instanceof AuthenticationError || err instanceof PermissionDeniedError) {
        throw new DecisionAuthError(message, err.status, { cause: err });
    }
    if (err instanceof APITimeoutError) {
        throw new DecisionTimeoutError(message, err.timeoutMs, { cause: err });
    }
    if (err instanceof APIConnectionError) {
        throw new DecisionConnectionError(message, { cause: err });
    }
    if (err instanceof APIError) {
        if (err.status < 500) {
            const raw = typeof err.body === 'string' ? err.body : (JSON.stringify(err.body) ?? '');
            throw new DecisionRequestError(message, err.status, raw.slice(0, 200) || undefined, { cause: err });
        }
        throw new DecisionBackendError(message, err.status, { cause: err });
    }
    if (err instanceof TypeSafeError) {
        throw new DecisionRequestError(message, undefined, message, { cause: err });
    }
    throw err;
}

/** @deprecated Use {@link createTypesafeProvider}. Same function, same behaviour. */
export const createTypesafeDriver = createTypesafeProvider;
