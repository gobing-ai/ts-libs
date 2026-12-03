import { getProcessEnv } from '@gobing-ai/ts-runtime';
import { createDecisionMaker, type DecisionMaker } from './contract/decision-maker';
import { DecisionConfigError } from './contract/errors';
import { DecisionRegistryError, UnknownDecisionMakerError } from './errors';
import { type ClefProviderOptions, createClefProvider } from './providers/clef';
import { createFmProvider, type FmProviderOptions } from './providers/fm/driver';
import { createGeminiProvider, type GeminiProviderOptions } from './providers/gemini';
import { createKevProvider, type KevProviderOptions } from './providers/kev';
import { type KevServerOptions, startKevServer } from './providers/kev-server';
import { createLayaProvider, type LayaPredictor, type LayaProviderOptions } from './providers/laya';
import type { LayaAgentLoader, LayaDevice } from './providers/laya-loader';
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
    /**
     * Registration filter (task 0132 R2). `'configured'` registers only the built-ins whose static
     * configuration is satisfied — evaluated **once, at construction**, which is the one place a
     * default registry would read the environment. A name list registers exactly those names, in
     * {@link BUILTIN_MAKER_NAMES} order. Omitted, all eight register and construction reads no env.
     */
    readonly only?: 'configured' | readonly BuiltinMakerName[];
}

/** Thrown by a factory when a required credential is absent from both options and env. */
function missing(name: string, envName: string): DecisionConfigError {
    return new DecisionConfigError(`${name}: missing ${envName}`, envName);
}

/**
 * One built-in's static requirement and its factory, kept in one entry (task 0132 R1) so readiness
 * and the factory cannot drift: the requirement is the only place that decides what is missing.
 */
interface BuiltinSpec {
    /** The first missing env variable or option name, or `undefined` when statically configured. */
    missing(): string | undefined;
    /** The factory body; a gap reported by {@link BuiltinSpec.missing} throws before it runs. */
    create(): DecisionMaker | Promise<DecisionMaker>;
}

/** Pair a built-in's requirement with its factory, so `configured()` and `resolve()` agree by construction. */
function builtinSpec(
    name: BuiltinMakerName,
    requirement: () => string | undefined,
    create: () => DecisionMaker | Promise<DecisionMaker>,
): BuiltinSpec {
    return {
        missing: requirement,
        create: () => {
            const gap = requirement();
            if (gap !== undefined) throw missing(name, gap);
            return create();
        },
    };
}

/**
 * The eight built-in specs, in {@link BUILTIN_MAKER_NAMES} order. Every requirement here reads
 * options and the lazily-invoked `env()` only — no filesystem, no network, no spawn — so
 * {@link DecisionMakerRegistry.configured} stays side-effect free.
 */
function builtinSpecs(
    providerOptions: BuiltinProviderOptions,
    env: () => Record<string, string | undefined>,
): Record<BuiltinMakerName, BuiltinSpec> {
    /** `laya-local` options, narrowed: the exported type is a union the registry validates at runtime. */
    const layaOptions = (): {
        agent?: LayaPredictor;
        modelDir?: string;
        device?: LayaDevice;
        loadAgent?: LayaAgentLoader;
    } =>
        (providerOptions['laya-local'] ?? {}) as {
            agent?: LayaPredictor;
            modelDir?: string;
            device?: LayaDevice;
            loadAgent?: LayaAgentLoader;
        };

    return {
        typesafe: builtinSpec(
            'typesafe',
            () => ((providerOptions.typesafe?.apiKey ?? env().TYPESAFE_API_KEY) ? undefined : 'TYPESAFE_API_KEY'),
            () => {
                const opts = providerOptions.typesafe ?? {};
                const apiKey = (opts.apiKey ?? env().TYPESAFE_API_KEY) as string;
                return createDecisionMaker({ provider: createTypesafeProvider({ ...opts, apiKey }) });
            },
        ),
        // With `autoStart` the factory needs a checkout: `startKevServer` refuses a kevDir-less one.
        // Without it, a caller-run server is assumed, so nothing static is missing.
        'kev-local': builtinSpec(
            'kev-local',
            () => {
                const autoStart = providerOptions['kev-local']?.autoStart;
                return autoStart !== undefined && !autoStart.kevDir ? 'kevDir' : undefined;
            },
            async () => {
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
            },
        ),
        // Availability is runtime, not static: the agent detector and the fm platform check both run
        // on the first ask, so nothing is missing at registration.
        'llm-agent': builtinSpec(
            'llm-agent',
            () => undefined,
            () => createDecisionMaker({ provider: createAgentProvider(providerOptions['llm-agent'] ?? {}) }),
        ),
        'fm-local': builtinSpec(
            'fm-local',
            () => undefined,
            () => createDecisionMaker({ provider: createFmProvider(providerOptions['fm-local'] ?? {}) }),
        ),
        // `agent` wins (unchanged path); otherwise the model directory, then `LAYA_MODEL_DIR`.
        'laya-local': builtinSpec(
            'laya-local',
            () => {
                const opts = layaOptions();
                if (opts.agent !== undefined) return undefined;
                return (opts.modelDir ?? env().LAYA_MODEL_DIR) ? undefined : 'LAYA_MODEL_DIR';
            },
            () => {
                const opts = layaOptions();
                if (opts.agent !== undefined) {
                    return createDecisionMaker({ provider: createLayaProvider({ agent: opts.agent }) });
                }
                const modelDir = (opts.modelDir ?? env().LAYA_MODEL_DIR) as string;
                return createDecisionMaker({
                    provider: createLayaProvider({ modelDir, device: opts.device, loadAgent: opts.loadAgent }),
                });
            },
        ),
        clef: builtinSpec(
            'clef',
            () => {
                const opts = providerOptions.clef ?? {};
                if (!(opts.accountId ?? env().CLOUDFLARE_ACCOUNT_ID)) return 'CLOUDFLARE_ACCOUNT_ID';
                return (opts.apiToken ?? env().CLOUDFLARE_API_TOKEN) ? undefined : 'CLOUDFLARE_API_TOKEN';
            },
            () => {
                const opts = providerOptions.clef ?? {};
                const accountId = (opts.accountId ?? env().CLOUDFLARE_ACCOUNT_ID) as string;
                const apiToken = (opts.apiToken ?? env().CLOUDFLARE_API_TOKEN) as string;
                return createDecisionMaker({ provider: createClefProvider({ ...opts, accountId, apiToken }) });
            },
        ),
        gemini: builtinSpec(
            'gemini',
            () => ((providerOptions.gemini?.apiKey ?? env().GEMINI_API_KEY) ? undefined : 'GEMINI_API_KEY'),
            () => {
                const opts = providerOptions.gemini ?? {};
                const apiKey = (opts.apiKey ?? env().GEMINI_API_KEY) as string;
                return createDecisionMaker({ provider: createGeminiProvider({ ...opts, apiKey }) });
            },
        ),
        openai: builtinSpec(
            'openai',
            () => ((providerOptions.openai?.apiKey ?? env().OPENAI_API_KEY) ? undefined : 'OPENAI_API_KEY'),
            () => {
                const opts = providerOptions.openai ?? {};
                const apiKey = (opts.apiKey ?? env().OPENAI_API_KEY) as string;
                return createDecisionMaker({ provider: createOpenAIProvider({ ...opts, apiKey }) });
            },
        ),
    };
}

/** Apply {@link BuiltinMakerOptions.only} to the built-in order, validating an explicit name list (R2). */
function selectBuiltins(
    only: BuiltinMakerOptions['only'],
    specs: Record<BuiltinMakerName, BuiltinSpec>,
): readonly BuiltinMakerName[] {
    if (only === undefined) return BUILTIN_MAKER_NAMES;
    if (only === 'configured') {
        return BUILTIN_MAKER_NAMES.filter((name) => specs[name].missing() === undefined);
    }
    for (const name of only) {
        if (!(BUILTIN_MAKER_NAMES as readonly string[]).includes(name)) {
            throw new DecisionRegistryError(
                `Unknown built-in maker '${String(name)}' in 'only' — expected 'configured' or a subset of ${BUILTIN_MAKER_NAMES.join(', ')}.`,
            );
        }
    }
    return BUILTIN_MAKER_NAMES.filter((name) => only.includes(name));
}

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

/**
 * Registry mapping plain names to {@link DecisionMaker}s (task 0091, ADR-033
 * § Maker registry). Built-ins are registered as lazy factories, so
 * `register`, `has` and `names` never construct a maker or driver; the first
 * `resolve` runs the factory and memoises the maker, while a failed factory
 * stays un-memoised so a later resolve retries (e.g. a model not yet
 * downloaded). {@link DecisionMakerRegistry.configured} answers the same
 * question statically, without running anything (task 0132 R1). No catalog
 * dependency — catalog code depends on this, never the reverse.
 */
export class DecisionMakerRegistry {
    private readonly entries = new Map<
        string,
        { source: MakerSource; maker?: DecisionMaker; pending?: Promise<DecisionMaker> }
    >();

    /** Per-built-in static requirement, captured at registration so `configured()` never re-derives it. */
    private readonly builtinMissing = new Map<string, () => string | undefined>();

    /**
     * Pre-registers the built-ins in {@link BUILTIN_MAKER_NAMES} order, unless `builtins: false`.
     * `builtins.only` narrows the set (task 0132 R2); with it omitted, all eight register and nothing
     * is read at construction.
     */
    constructor(options?: { builtins?: BuiltinMakerOptions | false }) {
        if (options?.builtins === false) return;
        const { providerOptions = {}, env: injectedEnv, only } = options?.builtins ?? {};
        // Read lazily: a factory that never runs never reads the environment. The one exception is
        // `only: 'configured'`, which has to read it once here to decide what to register.
        const env = (): Record<string, string | undefined> => injectedEnv ?? getProcessEnv();

        const specs = builtinSpecs(providerOptions, env);
        for (const name of selectBuiltins(only, specs)) {
            this.register(name, specs[name].create);
            this.builtinMissing.set(name, specs[name].missing);
        }
    }

    /**
     * The registered names whose static configuration is satisfied, in registration order (task 0132
     * R1) — the readiness query a consumer needs before routing work here. Pure: it reads the injected
     * options and the injected env only, never runs a factory, and never touches the network, the
     * filesystem or a process. Runtime availability (an installed agent CLI, an fm platform, a
     * reachable Kev server) is deliberately not modelled — those stay "configured" and surface
     * `no-backend` at ask time. A custom registration declares no requirement, so it always counts.
     */
    configured(): string[] {
        return this.names().filter((name) => this.builtinMissing.get(name)?.() === undefined);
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
     * Release the resources of already-resolved makers — a `kev-local` maker with `autoStart` owns a
     * child server process, and a `laya-local` maker owns a loaded ONNX agent. An unresolved factory
     * is never run to be disposed, and every entry returns to its unresolved state so a later
     * `resolve` rebuilds a working maker instead of handing back a closed one.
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
