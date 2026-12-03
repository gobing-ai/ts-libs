import { describe, expect, it } from 'bun:test';
import { joinPath } from '@gobing-ai/ts-runtime';
import { createLayaProvider, DecisionConfigError } from '../../src';
import { q } from '../../src/contract/types';
import { defaultLayaAgentLoader, loadVendoredAgent } from '../../src/providers/laya-loader';

const MODEL_DIR = joinPath(import.meta.dir, '..', 'fixtures', 'laya-model');
const QUESTIONS = { route: q.choice('Pick a route', { a: 'First', b: 'Second' }) };

/** The workspace has no `onnxruntime-node` installed, which is what makes the first branch reachable. */
describe('laya-local agent loader (task 0131 AC2)', () => {
    it('rejects with a DecisionConfigError naming onnxruntime-node when the optional peer is absent', async () => {
        const error = await defaultLayaAgentLoader(MODEL_DIR, { device: 'cpu' }).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('onnxruntime-node');
        expect((error as Error).message).toContain('onnxruntime-node');
        // The import failure rides along as the cause, so the operator sees why the peer did not load.
        expect((error as Error).cause).toBeInstanceOf(Error);
    });

    it('runs the vendored Agent.load and returns what it loaded', async () => {
        const agent = { predict: async () => ({ answers: {} }) };
        const vendor = {
            Agent: {
                load: async (modelDir: string, opts: { device?: string }) => {
                    expect(modelDir).toBe(MODEL_DIR);
                    expect(opts).toEqual({ device: 'cuda' });
                    return agent;
                },
            },
        };
        expect(await loadVendoredAgent(vendor, MODEL_DIR, { device: 'cuda' })).toBe(agent);
    });

    it('maps any vendored load failure to a DecisionConfigError naming LAYA_MODEL_DIR, keeping the cause', async () => {
        const cause = new Error('encoder.onnx is corrupt');
        const vendor = {
            Agent: {
                load: async () => {
                    throw cause;
                },
            },
        };
        const error = await loadVendoredAgent(vendor, MODEL_DIR, { device: 'cpu' }).then(
            () => undefined,
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(DecisionConfigError);
        expect((error as DecisionConfigError).variable).toBe('LAYA_MODEL_DIR');
        expect((error as Error).message).toContain('encoder.onnx is corrupt');
        expect((error as Error).cause).toBe(cause);
    });

    it('surfaces that rejection through the ask, and retries it instead of memoising it', async () => {
        const provider = createLayaProvider({ modelDir: MODEL_DIR });
        // Both attempts fail the same way: a rejected load is cleared, not memoised.
        for (const _attempt of [1, 2]) {
            const error = await provider.ask({ state: null, questions: QUESTIONS }).then(
                () => undefined,
                (e: unknown) => e,
            );
            expect((error as DecisionConfigError).variable).toBe('onnxruntime-node');
        }
    });
});

describe('laya-local agent loader under a bundler (downstream single-file bundles)', () => {
    it('inlines the vendored laya-ts, so a bundled consumer maps load failures to DecisionConfigError', async () => {
        // A consumer bundle (e.g. `bun build --target=bun`) must carry the vendored code: a computed
        // import path is left unresolved and fails with a raw module error next to the bundle.
        const result = await Bun.build({
            entrypoints: [joinPath(import.meta.dir, '..', '..', 'src', 'providers', 'laya-loader.ts')],
            target: 'bun',
        });
        expect(result.success).toBe(true);
        const code = await result.outputs[0]?.text();
        // No vendor import survives (neither the old relative path nor the `#laya-ts` alias)...
        // (Bun leaves `// src/vendor/laya-ts/...` path comments, so match import call sites only.)
        expect(code).not.toMatch(/import\(\s*["'](?:#laya-ts|[^"']*vendor\/laya-ts\/index\.js)["']\s*\)/);
        // ...because the vendored code itself is in the bundle.
        expect(code).toContain('Incompatible model');
    });
});
