/**
 * Node/Bun convenience bootstrap for `@gobing-ai/ts-infra`.
 *
 * Composes the portable `runApplication` with runtime-specific wiring:
 * - YAML config loading via `@gobing-ai/ts-runtime`
 * - Application-specific config validation with caller-provided validator
 * - File log sink via `node:fs`
 * - Bun SQLite DB adapter creation from config
 * - Optional Node OTel exporter initialization
 * - Optional Node scheduler adapter
 *
 * This subpath may import runtime-specific adapters. The portable bootstrap
 * subpath (`@gobing-ai/ts-infra/application`) must not.
 *
 * @module application-node
 */

import { appendFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createDbAdapter, type DbAdapter } from '@gobing-ai/ts-db';
import { createNodeFileSystem, interpolateTree, parseYamlObject } from '@gobing-ai/ts-runtime';

import { runApplication } from './application/index';
import { dbPlugin } from './application/plugins/builtins';
import type { Plugin } from './application/plugins/types';
import type {
    ApplicationBootstrapOptions,
    ApplicationConfigLoader,
    ApplicationConfigValidator,
    ApplicationRuntime,
    ApplicationStopReason,
    ConfigValidationResult,
    DbAdapterLike,
    EventMap,
    EventsOptions,
    InfraEvents,
    LoggingOptions,
    SchedulerOptions,
    TelemetryOptions,
} from './application/types';
import { resolveExecutionTimeoutMs } from './execution-policy';
import { parseCronExpression } from './scheduler/cron';
import type { SchedulerJobConfig } from './scheduler/types';
import { NodeSchedulerAdapter } from './scheduler-node';
import { initNodeTelemetry, shutdownNodeTelemetry } from './telemetry/otel-node';

// ── Errors ────────────────────────────────────────────────────────────────

/** Error thrown when application config validation fails. Includes file path and section name. */
export class ConfigValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ConfigValidationError';
    }
}

/** Platform timer maximum for `setTimeout` (2^31 - 1 ms). */
const MAX_TIMEOUT_MS = 2_147_483_647;

// ── Config validation helper ──────────────────────────────────────────────

/**
 * Validate a raw config section using the caller-provided validator.
 * Supports structural `safeParse`, `validate()`, `parse()`, and bare function forms.
 */
function validateAppConfig<TAppConfig>(
    validator: ApplicationConfigValidator<TAppConfig>,
    raw: unknown,
    section: string,
    filePath: string | undefined,
): TAppConfig {
    if (typeof validator === 'object' && 'safeParse' in validator) {
        const result: ConfigValidationResult<TAppConfig> = validator.safeParse(raw);
        if (!result.success) {
            const details = result.errors?.map((e) => `${e.path}: ${e.message}`).join('; ') ?? 'unknown error';
            throw new ConfigValidationError(
                `Application config validation failed in section "${section}"` +
                    (filePath ? ` (file: ${filePath})` : '') +
                    `: ${details}`,
            );
        }
        return result.data as TAppConfig;
    }

    if (typeof validator === 'function') {
        return (validator as (raw: unknown) => TAppConfig)(raw);
    }

    if (typeof validator === 'object' && 'validate' in validator) {
        return validator.validate(raw);
    }

    if (typeof validator === 'object' && 'parse' in validator) {
        return validator.parse(raw);
    }

    throw new ConfigValidationError(`Unsupported validator shape for section "${section}"`);
}

// ── Scheduler job validation (task 0734) ────────────────────────────

/**
 * Resolve and validate the bootstrap-level scheduler execution policy (A21),
 * rethrowing invalid values as {@link ConfigValidationError} with the exact
 * config path so startup aborts before the user `start` callback.
 */
function resolveBootstrapSchedulerTimeout(value: number | null | undefined): number | null {
    try {
        return resolveExecutionTimeoutMs('bootstrap.scheduler', value);
    } catch {
        throw new ConfigValidationError(
            `bootstrap.scheduler.timeoutMs must be a positive integer or null; received ${String(value)}`,
        );
    }
}

/** Max `intervalMinutes` so that `intervalMinutes * 60_000` fits in the platform timer maximum. */
const MAX_INTERVAL_MINUTES = Math.floor(MAX_TIMEOUT_MS / 60_000);

/**
 * Validate and normalize a raw `bootstrap.scheduler.jobs` array.
 *
 * Accepts only object entries, trims `name`/`command`/`cron`, enforces the
 * schedule XOR and `intervalMinutes` bounds, validates cron through the shared
 * internal parser, and rejects duplicate post-trim names case-sensitively.
 * Runs whether the scheduler is enabled or disabled; a disabled scheduler may
 * retain validated job definitions but creates no adapter (R4).
 *
 * Throws `ConfigValidationError` with a `bootstrap.scheduler.jobs.<index>.<field>`
 * path so a bad job aborts startup before the user `start` callback.
 */
function normalizeSchedulerJobs(raw: unknown): readonly SchedulerJobConfig[] {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) {
        throw new ConfigValidationError('bootstrap.scheduler.jobs must be an array');
    }

    const seen = new Set<string>();
    const jobs: SchedulerJobConfig[] = [];
    raw.forEach((item, index) => {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) {
            throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index} must be an object`);
        }
        const entry = item as Record<string, unknown>;
        const name = typeof entry.name === 'string' ? entry.name.trim() : '';
        const command = typeof entry.command === 'string' ? entry.command.trim() : '';
        const cron = typeof entry.cron === 'string' ? entry.cron.trim() : '';
        const interval = entry.intervalMinutes;
        const enabled = entry.enabled;
        if (enabled !== undefined && typeof enabled !== 'boolean') {
            throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index}.enabled must be a boolean`);
        }
        // Per-job execution policy (A21): undefined inherits, explicit null is
        // unlimited, otherwise a positive integer. Validated here so a bad
        // value aborts startup with the exact job path.
        const rawTimeout = entry.timeoutMs;
        let timeoutMs: number | null | undefined;
        if (rawTimeout !== undefined) {
            if (
                rawTimeout !== null &&
                (typeof rawTimeout !== 'number' || !Number.isInteger(rawTimeout) || rawTimeout <= 0)
            ) {
                throw new ConfigValidationError(
                    `bootstrap.scheduler.jobs.${index}.timeoutMs must be a positive integer or null`,
                );
            }
            timeoutMs = rawTimeout as number | null;
        }

        if (name === '') {
            throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index}.name must be a non-empty string`);
        }
        if (command === '') {
            throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index}.command must be a non-empty string`);
        }

        const hasCron = entry.cron !== undefined && entry.cron !== null;
        const hasInterval = interval !== undefined && interval !== null;
        if (hasCron === hasInterval) {
            throw new ConfigValidationError(
                `bootstrap.scheduler.jobs.${index} must have exactly one of intervalMinutes or cron`,
            );
        }

        if (seen.has(name)) {
            throw new ConfigValidationError(
                `bootstrap.scheduler.jobs.${index}.name duplicates the name of an earlier job: "${name}"`,
            );
        }
        seen.add(name);

        if (hasInterval) {
            if (
                typeof interval !== 'number' ||
                !Number.isInteger(interval) ||
                (interval as number) < 1 ||
                (interval as number) > MAX_INTERVAL_MINUTES
            ) {
                throw new ConfigValidationError(
                    `bootstrap.scheduler.jobs.${index}.intervalMinutes must be an integer in 1..${MAX_INTERVAL_MINUTES}`,
                );
            }
            jobs.push({ name, command, intervalMinutes: interval as number, timeoutMs, enabled });
        } else {
            if (cron === '') {
                throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index}.cron must be a non-empty string`);
            }
            try {
                parseCronExpression(cron);
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                throw new ConfigValidationError(`bootstrap.scheduler.jobs.${index}.cron: ${detail}`);
            }
            jobs.push({ name, command, cron, timeoutMs, enabled });
        }
    });

    return jobs;
}

// ── File sink helper ──────────────────────────────────────────────────────

/**
 * Expand `{YYYYMMDD}` / `{YYYYMM}` (local date) in a file path. Resolved per write,
 * so a long-running process rolls over to the next file without a restart.
 */
function expandDateTokens(path: string, now = new Date()): string {
    const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const dd = String(now.getDate()).padStart(2, '0');
    return path.replaceAll('{YYYYMMDD}', `${yyyymm}${dd}`).replaceAll('{YYYYMM}', yyyymm);
}

function isDirectoryPath(path: string): boolean {
    if (path.endsWith('/') || path.endsWith('\\')) return true;
    try {
        return statSync(path).isDirectory();
    } catch {
        return false;
    }
}

/** A directory `filePath` gets the daily-rotated `spur{YYYYMMDD}.log` inside it; a file path is used as-is. */
function createFileSink(filePath: string): (line: string) => void {
    const pattern = isDirectoryPath(filePath) ? join(filePath, 'spur{YYYYMMDD}.log') : filePath;
    return (line: string) => {
        try {
            const target = expandDateTokens(pattern);
            mkdirSync(dirname(target), { recursive: true });
            appendFileSync(target, line);
        } catch {
            // Best-effort — don't crash on log write failure
        }
    };
}

// ── Config loading ────────────────────────────────────────────────────────

interface LoadedConfig<TAppConfig> {
    bootstrapConfig: Record<string, unknown>;
    appConfig: TAppConfig | undefined;
}

function loadYamlConfig<TAppConfig>(
    loader: ApplicationConfigLoader<TAppConfig>,
    fileContent: string | undefined,
): LoadedConfig<TAppConfig> {
    const bootstrapSection = loader.bootstrapSection ?? 'bootstrap';

    let raw: Record<string, unknown>;
    if (fileContent !== undefined) {
        raw = parseYamlObject(fileContent);
    } else if (loader.overrides) {
        raw = { ...loader.overrides };
    } else {
        raw = {};
    }

    // Interpolate environment variables (Node/Bun only)
    raw = interpolateTree(raw) as Record<string, unknown>;

    // Extract bootstrap section
    const bootstrapSection_ = raw[bootstrapSection];
    const bootstrapConfig: Record<string, unknown> =
        typeof bootstrapSection_ === 'object' && bootstrapSection_ !== null
            ? (bootstrapSection_ as Record<string, unknown>)
            : {};

    // Extract app config section
    let appConfig: TAppConfig | undefined;
    if (loader.appConfig) {
        const appSection = loader.appSection;
        const appRaw = appSection
            ? raw[appSection]
            : (() => {
                  // Default: full remaining object minus bootstrap section
                  const remaining: Record<string, unknown> = {};
                  for (const [key, value] of Object.entries(raw)) {
                      if (key !== bootstrapSection) {
                          remaining[key] = value;
                      }
                  }
                  return remaining;
              })();

        appConfig = validateAppConfig(loader.appConfig, appRaw, appSection ?? '*', loader.configFile);
    }

    return { bootstrapConfig, appConfig };
}

// ── Node/Bun options ──────────────────────────────────────────────────────

/**
 * Telemetry options for the Node subpath: the portable flags plus OTLP export
 * wiring. Presence of `endpoint` (with `enabled` not false) turns on Node OTel
 * export via `@gobing-ai/ts-infra/otel-node`.
 */
export interface NodeTelemetryBootstrapOptions extends TelemetryOptions {
    /** OTLP/HTTP collector endpoint base, e.g. `http://localhost:4318`. */
    endpoint?: string;
    /** Extra headers sent on every OTLP request (e.g. an auth token). */
    headers?: Record<string, string>;
}

/** Options for the Node/Bun convenience {@link runNodeApplication}. */
export interface NodeApplicationOptions<TAppConfig = unknown, TEvents extends EventMap = InfraEvents> {
    /** YAML config loading options. When omitted, uses defaults. */
    readonly configLoader?: ApplicationConfigLoader<TAppConfig>;
    /** Inline bootstrap config (overrides YAML-loaded config). */
    readonly config?: {
        logging?: LoggingOptions;
        events?: EventsOptions<TEvents>;
        telemetry?: NodeTelemetryBootstrapOptions;
        scheduler?: SchedulerOptions;
    };
    /** Pre-built services to inject. */
    readonly services?: ApplicationBootstrapOptions<TAppConfig, TEvents>['services'];
    /** User callback: application logic. */
    readonly start: (app: ApplicationRuntime<TAppConfig, TEvents>) => Promise<void> | void;
    /** User callback: cleanup before services shut down. */
    readonly stop?: (
        app: ApplicationRuntime<TAppConfig, TEvents>,
        reason: ApplicationStopReason,
    ) => Promise<void> | void;
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Node/Bun convenience application bootstrap.
 *
 * Extends the portable `runApplication` with:
 * - YAML config file loading with section splitting
 * - Application-specific config validation
 * - File log sink creation from `logging.filePath`
 * - Bun SQLite DB adapter creation when `database.enabled` + `database.driver`
 * - Optional Node OTel telemetry exporter
 * - Optional Node scheduler adapter
 *
 * @example
 * ```ts
 * import { runNodeApplication } from '@gobing-ai/ts-infra/application-node';
 *
 * await runNodeApplication({
 *     configLoader: {
 *         configFile: 'config/app.yaml',
 *         bootstrapSection: 'bootstrap',
 *         appSection: 'billing',
 *         appConfig: {
 *             safeParse(raw) {
 *                 return billingSchema.safeParse(raw);
 *             },
 *         },
 *     },
 *     async start(app) {
 *         app.logger.info('started');
 *     },
 * });
 * ```
 */
export async function runNodeApplication<TAppConfig = unknown, TEvents extends EventMap = InfraEvents>(
    options: NodeApplicationOptions<TAppConfig, TEvents>,
): Promise<ApplicationRuntime<TAppConfig, TEvents>> {
    // ── Load config ─────────────────────────────────────────────────────
    let loadedAppConfig: TAppConfig | undefined;
    let yamlBootstrap: Record<string, unknown> = {};

    if (options.configLoader?.configFile) {
        const fileContent = readFileSync(options.configLoader.configFile, 'utf-8');
        const loaded = loadYamlConfig(options.configLoader, fileContent);
        yamlBootstrap = loaded.bootstrapConfig;
        loadedAppConfig = loaded.appConfig;
    } else if (options.configLoader) {
        const loaded = loadYamlConfig(options.configLoader, undefined);
        yamlBootstrap = loaded.bootstrapConfig;
        loadedAppConfig = loaded.appConfig;
    }

    // ── Resolve bootstrap config from YAML + inline options ────────────
    const yamlLog = yamlBootstrap.logging as Partial<LoggingOptions> | undefined;
    const yamlTel = yamlBootstrap.telemetry as Partial<NodeTelemetryBootstrapOptions> | undefined;
    const yamlSched = yamlBootstrap.scheduler as Partial<SchedulerOptions> | undefined;
    const yamlEvents = yamlBootstrap.events as Partial<EventsOptions<TEvents>> | undefined;
    const databaseOpts = (yamlBootstrap.database ?? {}) as Record<string, unknown>;

    const loggingOpts: Partial<LoggingOptions> = { ...yamlLog, ...options.config?.logging };
    const telemetryOpts: Partial<NodeTelemetryBootstrapOptions> = { ...yamlTel, ...options.config?.telemetry };
    const schedulerOpts: Partial<SchedulerOptions> = { ...yamlSched, ...options.config?.scheduler };
    const eventsOpts: EventsOptions<TEvents> = { ...yamlEvents, ...options.config?.events };

    const logFilePath = (yamlBootstrap.logging as Record<string, unknown> | undefined)?.filePath as string | undefined;
    const loggingConfig: Partial<LoggingOptions> =
        typeof logFilePath === 'string' ? { ...loggingOpts, fileSink: createFileSink(logFilePath) } : loggingOpts;

    // ── Scheduler adapter + jobs ────────────────────────────────────────
    // Honour a caller-supplied `SchedulerOptions.adapter` (documented injection
    // point, application/types.ts:82) instead of unconditionally overwriting
    // it. Only default-construct a NodeSchedulerAdapter when none was provided.
    // `drainTimeoutMs` (ADR-024) is reachable by passing a pre-built adapter;
    // the auto-wired default keeps the 30000 ms bound (CHANGELOG.md:16).
    //
    // Declarative jobs (task 0734) are validated and normalized whether or not
    // the scheduler is enabled — a disabled scheduler may retain validated job
    // definitions but creates no adapter and runs nothing (R4).
    const schedulerConfig: SchedulerOptions = {
        enabled: schedulerOpts.enabled === true,
        autoStart: schedulerOpts.autoStart,
        jobs: normalizeSchedulerJobs((schedulerOpts as Partial<SchedulerOptions>).jobs),
        // Bootstrap-level execution policy (A21): validated with the exact
        // config path so a bad value aborts startup before the user callback.
        timeoutMs: resolveBootstrapSchedulerTimeout(schedulerOpts.timeoutMs),
    };
    if (schedulerConfig.enabled) {
        schedulerConfig.adapter =
            schedulerOpts.adapter ?? new NodeSchedulerAdapter({ timeoutMs: schedulerConfig.timeoutMs });
        if (schedulerOpts.entries) {
            schedulerConfig.entries = schedulerOpts.entries;
        }
    }

    // ── Node-owned plugins ──────────────────────────────────────────────
    const plugins: Plugin[] = [];
    let dbAdapter: DbAdapterLike | undefined = options.services?.db;

    // Node OTel telemetry as a failFast plugin
    const otlpEndpoint = telemetryOpts.endpoint;
    if (telemetryOpts.enabled !== false && otlpEndpoint) {
        const otlpHeaders = telemetryOpts.headers;
        const serviceName = telemetryOpts.serviceName ?? 'ts-libs';
        plugins.push({
            name: 'builtin:node-telemetry',
            version: '0.0.0',
            failFast: true,
            // Providers must register during loadAll: the OTel metrics API has no
            // proxy provider, so instruments created by telemetryPlugin's onStart
            // (`initMetrics` pre-warm) bind permanently to whatever meter provider
            // is global at that moment. loadAll runs before every onStart.
            onLoad: async () => {
                initNodeTelemetry({
                    serviceName,
                    endpoint: otlpEndpoint,
                    ...(otlpHeaders ? { headers: otlpHeaders } : {}),
                });
            },
            onStop: async () => {
                await shutdownNodeTelemetry();
            },
        });
    }

    // DB adapter (owned — registered as a plugin with fail-soft close)
    if (!dbAdapter && databaseOpts.enabled === true) {
        const driver = databaseOpts.driver as string | undefined;
        if (driver === 'bun-sqlite') {
            const adapter = await createDbAdapter({
                driver: 'bun-sqlite',
                url: databaseOpts.url as string | undefined,
            });
            dbAdapter = adapter as DbAdapter;
            plugins.push(dbPlugin(dbAdapter));
        } else {
            throw new ConfigValidationError(
                `database.enabled is true but driver ${driver ? `"${driver}"` : 'is missing'} is not supported ` +
                    `(expected "bun-sqlite"). Provide a supported driver or inject a DbAdapter via services.db.`,
            );
        }
    }

    // ── Inject Node file observer (ADR-011 writer for the JSONL bus log) ──
    // The portable `runApplication` never opens files; the Node subpath
    // supplies the writer and resolves the default path against the project
    // root. Caller-provided `services.fileObserverWriter` and
    // `config.events.filePath` overrides win; `fileObserver: false` disables.
    const injectedFileSystem = createNodeFileSystem();
    const fileObserverWriter = options.services?.fileObserverWriter ?? {
        ensureDir: (dir: string) => {
            try {
                mkdirSync(expandDateTokens(dir), { recursive: true });
            } catch (error) {
                // ensureDir contract: an existing directory is success. Node
                // semantics already suppress EEXIST with `recursive: true`, but
                // Bun on Windows still leaks EEXIST (observed for '.'), so
                // tolerate it explicitly; anything else is a real failure.
                if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error;
            }
        },
        appendFile: (path: string, content: string) => {
            const target = expandDateTokens(path);
            mkdirSync(dirname(target), { recursive: true });
            appendFileSync(target, content);
        },
    };
    // Monthly file by default so the raw bus trace never grows unbounded in one file.
    const eventsFilePath =
        eventsOpts.filePath ?? injectedFileSystem.resolve('.spur', 'logs', 'system-events{YYYYMM}.jsonl');
    const eventsConfig: EventsOptions<TEvents> = {
        ...eventsOpts,
        filePath: eventsFilePath,
        ...(eventsOpts.fileObserver === false ? {} : { fileObserver: true }),
    };

    // ── Delegate to portable runApplication ─────────────────────────────
    // Node-specific cleanup is handled by plugins in the service ring —
    // node-telemetry onStop, owned-db onStop. No manual try/catch or stop
    // override needed.
    return await runApplication<TAppConfig, TEvents>({
        config: {
            ...options.config,
            logging: loggingConfig,
            telemetry: telemetryOpts,
            scheduler: schedulerConfig,
            events: eventsConfig,
        },
        appConfig: loadedAppConfig,
        services: { ...options.services, fileObserverWriter, ...(dbAdapter ? { db: dbAdapter } : {}) },
        start: options.start,
        stop: options.stop,
        plugins: plugins.length ? plugins : undefined,
    });
}
