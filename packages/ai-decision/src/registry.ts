import { getProcessEnv } from '@gobing-ai/ts-runtime';
import { createDecisionMaker, type DecisionMaker } from './contract/decision-maker';
import { DecisionConfigError } from './contract/errors';
import { DecisionRegistryError, UnknownDecisionMakerError } from './errors';
import { type ClefProviderOptions, createClefProvider } from './providers/clef';
import { createFmProvider, type FmProviderOptions } from './providers/fm/driver';
import { createGeminiProvider, type GeminiProviderOptions } from './providers/gemini';
import { createKevProvider, type KevProviderOptions } from './providers/kev';
import { type KevServerOptions, startKevServer } from './providers/kev-server';
import { createLayaProvider, type LayaProviderOptions } from './providers/laya';
import { type AgentProviderOptions, createAgentProvider } from './providers/llm-agent';
import { createOpenAIProvider, type OpenAIProviderOptions } from './providers/openai';
import { createTypesafeProvider, type TypesafeProviderOptions } from './providers/typesafe';

/** A maker, or a lazy factory for one (sync or async). Factories run on first `resolve` and are memoised on success. */
export type MakerSource = DecisionMaker | (() => DecisionMaker | Promise<DecisionMaker>);

/**
 * The built-in makers, in registration order (task 0126 R3). `kev-local` is the local fallback;
 * `llm-agent`, `fm-local` and `laya-local` are the local providers; `clef`, `gemini` and `openai`
 * are the hosted ones.
 */
export const BUILTIN_MAKER_NAMES = [
    'typesafe',
    'kev-local',
    'llm-agent',
    'fm-local',
    'laya-local',
    'clef',
    'gemini',
    'openai',
] as const;

/** One built-in maker name. */
export type BuiltinMakerName = (typeof BUILTIN_MAKER_NAMES)[number];

/** Per-name provider options. Explicit values win over the environment fallbacks. */
export interface BuiltinProviderOptions {
    readonly typesafe?: Partial<TypesafeProviderOptions>;
    /** `autoStart` opts into the library-owned Kev process (ADR-046): first resolve starts it, dispose stops it. */
    readonly 'kev-local'?: KevProviderOptions & { autoStart?: KevServerOptions };
    readonly 'llm-agent'?: AgentProviderOptions;
    readonly 'fm-local'?: FmProviderOptions;
    readonly 'laya-local'?: Partial<LayaProviderOptions>;
    readonly clef?: Partial<ClefProviderOptions>;
    readonly gemini?: Partial<GeminiProviderOptions>;
    readonly openai?: Partial<OpenAIProviderOptions>;
}

/**
 * Options for the built-in makers pre-registered by {@link DecisionMakerRegistry} (task 0126 R4):
 * a typed per-name options bag plus an injectable environment, read inside each factory — never at
 * construction, so `names()`/`has()` stay free of env reads and network access.
 */
export interface BuiltinMakerOptions {
    readonly providerOptions?: BuiltinProviderOptions;
    /** Default: `getProcessEnv()`. Injected here so tests never mutate the process environment. */
    readonly env?: Record<string, string | undefined>;
}

/** Thrown by a factory when a required credential is absent from both options and env. */
function missing(name: string, envName: string): DecisionConfigError {
    return new DecisionConfigError(`${name}: missing ${envName}`, envName);
}

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

/**
 * Registry mapping plain names to {@link DecisionMaker}s (task 0091, ADR-033
 * § Maker registry). Built-ins are registered as lazy factories, so
 * `register`, `has` and `names` never construct a maker or driver; the first
 * `resolve` runs the factory and memoises the maker, while a failed factory
 * stays un-memoised so a later resolve retries (e.g. a model not yet
 * downloaded). No catalog dependency — catalog code depends on this, never
 * the reverse.
 */
export class DecisionMakerRegistry {
    private readonly entries = new Map<
        string,
        { source: MakerSource; maker?: DecisionMaker; pending?: Promise<DecisionMaker> }
    >();

    /** Pre-registers every name in {@link BUILTIN_MAKER_NAMES}, in that order, unless `builtins: false`. */
    constructor(options?: { builtins?: BuiltinMakerOptions | false }) {
        if (options?.builtins === false) return;
        const { providerOptions = {}, env: injectedEnv } = options?.builtins ?? {};
        // Read lazily: a factory that never runs never reads the environment.
        const env = (): Record<string, string | undefined> => injectedEnv ?? getProcessEnv();

        this.register('typesafe', () => {
            const opts = providerOptions.typesafe ?? {};
            const apiKey = opts.apiKey ?? env().TYPESAFE_API_KEY;
            if (!apiKey) throw missing('typesafe', 'TYPESAFE_API_KEY');
            return createDecisionMaker({ provider: createTypesafeProvider({ ...opts, apiKey }) });
        });
        this.register('kev-local', async () => {
            const { autoStart, ...opts } = providerOptions['kev-local'] ?? {};
            const baseURL = opts.baseURL ?? env().KEV_BASE_URL ?? 'http://127.0.0.1:8008';
            if (autoStart === undefined) {
                return createDecisionMaker({ provider: createKevProvider({ ...opts, baseURL }) });
            }
            // Opt-in library-owned server (ADR-046): the apiKey travels into the child as KEV_API_KEY
            // and autoStart's own fields win over it.
            const server = await startKevServer({
                ...(opts.apiKey !== undefined ? { apiKey: opts.apiKey } : {}),
                ...autoStart,
            });
            const provider = createKevProvider({ ...opts, baseURL: server.baseURL });
            return createDecisionMaker({
                provider: {
                    ...provider,
                    // Both steps awaited, so `maker.dispose()` resolves only after the process exited.
                    dispose: async () => {
                        await provider.dispose?.();
                        await server.dispose();
                    },
                },
            });
        });
        // Lazy like the rest: agent detection runs inside the first `ask`, so an unavailable agent
        // surfaces as a fallback rather than a construction failure.
        this.register('llm-agent', () =>
            createDecisionMaker({ provider: createAgentProvider(providerOptions['llm-agent'] ?? {}) }),
        );
        // The fm platform check runs at first resolve, not registration.
        this.register('fm-local', () =>
            createDecisionMaker({ provider: createFmProvider(providerOptions['fm-local'] ?? {}) }),
        );
        // The caller loads the laya-ts agent, so a missing one is a resolver-side config error.
        this.register('laya-local', () =>
            createDecisionMaker({
                provider: createLayaProvider(providerOptions['laya-local'] as LayaProviderOptions),
            }),
        );
        this.register('clef', () => {
            const opts = providerOptions.clef ?? {};
            const accountId = opts.accountId ?? env().CLOUDFLARE_ACCOUNT_ID;
            if (!accountId) throw missing('clef', 'CLOUDFLARE_ACCOUNT_ID');
            const apiToken = opts.apiToken ?? env().CLOUDFLARE_API_TOKEN;
            if (!apiToken) throw missing('clef', 'CLOUDFLARE_API_TOKEN');
            return createDecisionMaker({ provider: createClefProvider({ ...opts, accountId, apiToken }) });
        });
        this.register('gemini', () => {
            const opts = providerOptions.gemini ?? {};
            const apiKey = opts.apiKey ?? env().GEMINI_API_KEY;
            if (!apiKey) throw missing('gemini', 'GEMINI_API_KEY');
            return createDecisionMaker({ provider: createGeminiProvider({ ...opts, apiKey }) });
        });
        this.register('openai', () => {
            const opts = providerOptions.openai ?? {};
            const apiKey = opts.apiKey ?? env().OPENAI_API_KEY;
            if (!apiKey) throw missing('openai', 'OPENAI_API_KEY');
            return createDecisionMaker({ provider: createOpenAIProvider({ ...opts, apiKey }) });
        });
    }

    /** Register a maker or factory under `name`; chains. Throws on a bad or already-registered name. */
    register(name: string, source: MakerSource): this {
        if (!NAME_PATTERN.test(name)) {
            throw new DecisionRegistryError(`Invalid decision maker name '${name}' — must match ${NAME_PATTERN}.`);
        }
        if (this.entries.has(name)) {
            throw new DecisionRegistryError(`Decision maker '${name}' is already registered.`);
        }
        this.entries.set(name, { source });
        return this;
    }

    has(name: string): boolean {
        return this.entries.has(name);
    }

    names(): string[] {
        return [...this.entries.keys()];
    }

    /**
     * Resolve `name` to a maker, running and memoising a factory on first use. Factory errors
     * propagate unchanged. Concurrent resolves of one name share a single in-flight factory run
     * so every caller gets the same instance; a rejected run is cleared so a later resolve retries.
     */
    async resolve(name: string): Promise<DecisionMaker> {
        const entry = this.entries.get(name);
        if (entry === undefined) {
            throw new UnknownDecisionMakerError(
                `Unknown decision maker '${name}' — register it or use a built-in.`,
                name,
            );
        }
        if (entry.maker) return entry.maker;
        // A check-then-set across `await` would let two concurrent callers run the factory and
        // receive different instances, so the run itself is memoised while in flight. The
        // rejection teardown attaches via .catch instead of a try/finally inside the run: with a
        // finally-based clear, Bun's test runner reports the settled rejection as an unhandled
        // error when a later resolve retries (false positive).
        if (!entry.pending) {
            const run = (async () => {
                const maker = typeof entry.source === 'function' ? await entry.source() : entry.source;
                entry.maker = maker;
                return maker;
            })();
            run.catch(() => {
                if (entry.pending === run) entry.pending = undefined; // allow a later resolve to retry
            });
            entry.pending = run;
        }
        return await entry.pending;
    }

    /**
     * Release the resources of already-resolved makers — a `laya-local` maker holds a warm Python
     * worker whose open pipes keep the calling process alive until it is closed. An unresolved
     * factory is never run to be disposed, and every entry returns to its unresolved state so a
     * later `resolve` rebuilds a working maker instead of handing back a closed one.
     */
    async dispose(name?: string): Promise<void> {
        const names = name === undefined ? this.names() : [name];
        for (const key of names) {
            const entry = this.entries.get(key);
            if (entry === undefined) continue;
            // Wait out an in-flight factory rather than releasing around it: it may complete after
            // this loop and leave a live worker with nobody holding a reference. A failed run has
            // nothing to release.
            const maker = entry.maker ?? (await entry.pending?.catch(() => undefined));
            entry.maker = undefined;
            entry.pending = undefined;
            await maker?.dispose?.();
        }
    }
}
