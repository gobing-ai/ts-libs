/**
 * The local Kev provider (ADR-045): the TypeSafe provider pointed at a caller-run Kev server
 * (`kev.serve`, `http://127.0.0.1:8008`, model `kev-latest`). Kev implements the System One wire
 * unchanged, so reusing the TypeSafe provider is the whole integration — a second wire client would
 * be duplication. Server lifecycle (start/stop/probe) is deliberately out of scope: feature O5 owns it.
 */

import type { DecisionProvider } from '../contract/types';
import { createTypesafeProvider } from './typesafe';

/** Construction options for {@link createKevProvider}. Every field has a local default. */
export interface KevProviderOptions {
    /** Kev server base URL. Default: `http://127.0.0.1:8008`. */
    baseURL?: string;
    /** Model id sent upstream. Default: `kev-latest`; a per-call `model` still wins. */
    model?: string;
    /** Bearer token. Default: `local` — a local server accepts any non-empty value. */
    apiKey?: string;
    /** Request timeout in milliseconds. Default: the TypeSafe provider's. */
    timeoutMs?: number;
    /** Injected fetch (tests). */
    fetch?: typeof fetch;
}

/**
 * Build the `kev-local` provider. No request is made at construction, and the Kev server is never
 * started or probed here; an unreachable server surfaces on the first `ask` as
 * `DecisionConnectionError`.
 */
export function createKevProvider(options: KevProviderOptions = {}): DecisionProvider {
    const typesafe = createTypesafeProvider({
        apiKey: options.apiKey ?? 'local',
        baseURL: options.baseURL ?? 'http://127.0.0.1:8008',
        model: options.model ?? 'kev-latest',
        // Kev expects plain JSON; the SDK compresses larger bodies by default.
        compression: false,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
        ...(options.fetch !== undefined ? { fetch: options.fetch } : {}),
    });
    // The name is the registry/discovery identity, so it overrides the wrapped provider's.
    return { ...typesafe, name: 'kev-local' };
}
