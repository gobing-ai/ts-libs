import { describe, expect, it } from 'bun:test';
import {
    createKevProvider,
    type DecisionConfigError,
    DecisionConnectionError,
    DecisionMakerRegistry,
    q,
} from '../../src';
import { requestBodyText, streamedJson } from '../helpers/sdk-fetch';

/** Record one request and answer with the System One envelope the TypeSafe wire expects. */
function stubFetch() {
    const requests: Array<{ url: string; body: Record<string, unknown>; auth: string; encoding: string | null }> = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        requests.push({
            url: String(input),
            body: JSON.parse(requestBodyText(init)) as Record<string, unknown>,
            auth: headers.Authorization ?? '',
            encoding: new Headers(init?.headers).get('content-encoding'),
        });
        return streamedJson({
            model: 'kev-latest',
            answers: { go: { type: 'choice', choice: 'yes', confidence: 0.9, probabilities: { yes: 0.9, no: 0.1 } } },
        });
    }) as unknown as typeof fetch;
    return { requests, fetchImpl };
}

describe('kev-local provider (task 0126 R1/R2)', () => {
    it('targets the local Kev server with the kev-latest model and a non-empty bearer', async () => {
        const { requests, fetchImpl } = stubFetch();
        const provider = createKevProvider({ fetch: fetchImpl });
        expect(provider.name).toBe('kev-local');

        const answers = await provider.ask({ state: null, questions: { go: q.choice('Go?', { yes: 'Y', no: 'N' }) } });
        expect(answers.go).toMatchObject({ kind: 'choice', label: 'yes' });

        const [request] = requests;
        expect(request?.url.startsWith('http://127.0.0.1:8008/')).toBe(true);
        expect(request?.body.model).toBe('kev-latest');
        expect(request?.auth.length).toBeGreaterThan('Bearer '.length);
    });

    it('sends large Kev requests as uncompressed JSON', async () => {
        const { requests, fetchImpl } = stubFetch();
        const provider = createKevProvider({ fetch: fetchImpl });
        const prompt = 'type error in source.ts:12 '.repeat(60);
        await provider.ask({ state: null, questions: { go: q.choice(prompt, { yes: 'Y', no: 'N' }) } });
        expect(requests[0]?.encoding).toBeNull();
        expect(JSON.stringify(requests[0]?.body)).toContain(prompt);
    });

    it('honours baseURL, model and apiKey overrides, and a per-call model wins', async () => {
        const { requests, fetchImpl } = stubFetch();
        const provider = createKevProvider({
            baseURL: 'http://127.0.0.1:9999',
            model: 'kev-other',
            apiKey: 'explicit',
            fetch: fetchImpl,
        });
        await provider.ask({ state: null, questions: { go: q.choice('Go?', { yes: 'Y', no: 'N' }) } });
        await provider.ask({
            state: null,
            questions: { go: q.choice('Go?', { yes: 'Y', no: 'N' }) },
            model: 'kev-per-call',
        });

        expect(requests[0]?.url.startsWith('http://127.0.0.1:9999/')).toBe(true);
        expect(requests[0]?.body.model).toBe('kev-other');
        expect(requests[0]?.auth).toBe('Bearer explicit');
        expect(requests[1]?.body.model).toBe('kev-per-call');
    });

    it('R2 — a refused connection surfaces as DecisionConnectionError', async () => {
        const refused = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
        const error = await createKevProvider({ fetch: refused })
            .ask({ state: null, questions: { go: q.noul('Go?') } })
            .then(
                () => undefined,
                (e: unknown) => e,
            );
        expect(error).toBeInstanceOf(DecisionConnectionError);
    });

    it('R5 — a missing credential on a hosted built-in is a DecisionConfigError from the factory', async () => {
        const registry = new DecisionMakerRegistry({ builtins: { env: {} } });
        const error = await registry.resolve('gemini').then(
            () => undefined,
            (e: unknown) => e,
        );
        expect((error as DecisionConfigError).variable).toBe('GEMINI_API_KEY');
    });
});
