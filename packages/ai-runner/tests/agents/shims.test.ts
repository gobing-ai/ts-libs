import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    AGENT_SHIMS,
    type AgentName,
    DISPLAY_ORDER,
    getAgentSessionCapability,
    getAgentShim,
    isAgentName,
    resolveAgentName,
    TIER1_PRIORITY,
    TIER2_AGENTS,
} from '../../src/agents/shims';

describe('Agent shims', () => {
    test('isAgentName returns true for canonical ids, aliases, and false for unknown', () => {
        // Canonical ids
        expect(isAgentName('claude')).toBe(true);
        expect(isAgentName('codex')).toBe(true);
        expect(isAgentName('gemini')).toBe(true);
        expect(isAgentName('pi')).toBe(true);
        expect(isAgentName('opencode')).toBe(true);
        expect(isAgentName('antigravity-cli')).toBe(true);
        expect(isAgentName('openclaw')).toBe(true);
        expect(isAgentName('hermes')).toBe(true);
        expect(isAgentName('omp')).toBe(true);
        expect(isAgentName('grok')).toBe(true);
        expect(isAgentName('deepseek')).toBe(true);
        expect(isAgentName('agy')).toBe(true);

        expect(isAgentName('')).toBe(false);
        expect(isAgentName('cursor')).toBe(false);
        expect(isAgentName('copilot')).toBe(false);
    });

    test('isAgentName no longer narrows; resolveAgentName yields the canonical', () => {
        const candidate = 'antigravity';
        // isAgentName is alias-aware membership only (no narrowing); resolve to get canonical.
        if (isAgentName(candidate)) {
            const canonical = resolveAgentName(candidate);
            if (canonical === undefined) expect.unreachable('antigravity should resolve');
            else {
                const shim = getAgentShim(canonical);
                expect(shim.name).toBe('antigravity-cli');
            }
        }
    });

    test('getAgentShim returns correct shim for every canonical agent', () => {
        const names = Object.keys(AGENT_SHIMS) as AgentName[];
        for (const name of names) {
            const shim = getAgentShim(name);
            expect(shim.name).toBe(name);
            expect(shim.command).toBeString();
            expect([1, 2]).toContain(shim.tier);
            expect(shim.getHelpCommand().command).toBe(shim.command);
            // fm has no --version flag; its probe is the absolute-path `what` (task 0083).
            if (shim.name !== 'fm') expect(shim.getVersionCommand().command).toBe(shim.command);
            expect(shim.getPromptCommand({ input: 'test' }).args).toBeArray();
        }
    });

    test('TIER2_AGENTS contains openclaw only (antigravity promoted to tier-1 antigravity-cli)', () => {
        expect(TIER2_AGENTS.has('openclaw')).toBe(true);
        expect(TIER2_AGENTS.has('antigravity-cli')).toBe(false);
        expect(TIER2_AGENTS.has('claude')).toBe(false);
        expect(TIER2_AGENTS.has('pi')).toBe(false);
    });

    test('DISPLAY_ORDER includes all bundled canonical agents with no duplicates', () => {
        expect(DISPLAY_ORDER.length).toBeGreaterThanOrEqual(10);
        expect(new Set(DISPLAY_ORDER).size).toBe(DISPLAY_ORDER.length);
        expect(DISPLAY_ORDER).toContain('grok');
        expect(DISPLAY_ORDER).toContain('deepseek');
        for (const name of DISPLAY_ORDER) {
            expect(isAgentName(name)).toBe(true);
        }
        // Every canonical id appears in DISPLAY_ORDER exactly once.
        expect(new Set(DISPLAY_ORDER).size).toBe(Object.keys(AGENT_SHIMS).length);
    });

    test('TIER1_PRIORITY contains only tier-1 agents in priority order', () => {
        for (const name of TIER1_PRIORITY) {
            expect(getAgentShim(name).tier).toBe(1);
        }
    });
});

describe('resolveAgentName', () => {
    test('canonical ids resolve to themselves', () => {
        expect(resolveAgentName('claude')).toBe('claude');
        expect(resolveAgentName('pi')).toBe('pi');
        expect(resolveAgentName('omp')).toBe('omp');
        expect(resolveAgentName('hermes')).toBe('hermes');
        expect(resolveAgentName('antigravity-cli')).toBe('antigravity-cli');
        expect(resolveAgentName('openclaw')).toBe('openclaw');
        expect(resolveAgentName('grok')).toBe('grok');
    });

    test('alias resolves to canonical', () => {
        expect(resolveAgentName('antigravity')).toBe('antigravity-cli');
        // The `agy` binary identity is also an alias (task 0038 R4).
        expect(resolveAgentName('agy')).toBe('antigravity-cli');
    });

    test('deprecated-but-not-aliased id resolves to itself', () => {
        // gemini is deprecated (replacedBy antigravity-cli) but NOT aliased — it stays canonical.
        expect(resolveAgentName('gemini')).toBe('gemini');
    });

    test('unknown id resolves to undefined', () => {
        expect(resolveAgentName('cursor')).toBeUndefined();
        expect(resolveAgentName('')).toBeUndefined();
        expect(resolveAgentName('antigravity-ide')).toBeUndefined();
    });

    test('getAgentShim resolves alias to the canonical shim binary', () => {
        // 'antigravity' alias → antigravity-cli shim → binary 'agy'
        const canonical = resolveAgentName('antigravity');
        expect(canonical).toBe('antigravity-cli');
        expect(getAgentShim(canonical ?? 'antigravity-cli').command).toBe('agy');
    });
});

describe('new agent shims', () => {
    test('omp shim builds Pi-compatible argv', () => {
        const shim = getAgentShim('omp');
        expect(shim.command).toBe('omp');
        expect(shim.tier).toBe(1);
        // one-shot
        expect(shim.getPromptCommand({ input: 'ship it', mode: 'json' })).toEqual({
            command: 'omp',
            args: ['--no-session', '-p', 'ship it', '--mode', 'json'],
        });
        // resume
        expect(shim.getPromptCommand({ input: '', continue: true })).toEqual({
            command: 'omp',
            args: ['-p', '', '-c', '--mode', 'text'],
        });
        // model override
        expect(shim.getPromptCommand({ input: 'x', model: 'gpt-5' })).toEqual({
            command: 'omp',
            args: ['--no-session', '-p', 'x', '--model', 'gpt-5', '--mode', 'text'],
        });
        // auth + help + version
        expect(shim.getAuthCommand()).toEqual({ command: 'omp', args: ['--list-models'] });
        expect(shim.getHelpCommand()).toEqual({ command: 'omp', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'omp', args: ['--version'] });
    });

    test('hermes shim builds chat -q argv', () => {
        const shim = getAgentShim('hermes');
        expect(shim.command).toBe('hermes');
        expect(shim.tier).toBe(1);
        expect(shim.getPromptCommand({ input: 'review the repo' })).toEqual({
            command: 'hermes',
            args: ['chat', '-q', 'review the repo'],
        });
        expect(shim.getPromptCommand({ input: 'x', continue: true, model: 'claude-sonnet-4' })).toEqual({
            command: 'hermes',
            args: ['chat', '-q', 'x', '--continue', '-m', 'claude-sonnet-4'],
        });
        expect(shim.getAuthCommand()).toEqual({ command: 'hermes', args: ['doctor'] });
        expect(shim.getHelpCommand()).toEqual({ command: 'hermes', args: ['chat', '--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'hermes', args: ['--version'] });
    });

    test('antigravity-cli shim builds agy -p argv (tier 1)', () => {
        const shim = getAgentShim('antigravity-cli');
        expect(shim.command).toBe('agy');
        expect(shim.tier).toBe(1);
        expect(shim.getPromptCommand({ input: 'ship it' })).toEqual({
            command: 'agy',
            args: ['-p', 'ship it', '--mode', 'accept-edits', '--dangerously-skip-permissions'],
        });
        expect(shim.getPromptCommand({ input: 'x', continue: true, model: 'claude-opus-4' })).toEqual({
            command: 'agy',
            args: [
                '-p',
                'x',
                '--mode',
                'accept-edits',
                '--dangerously-skip-permissions',
                '--continue',
                '--model',
                'claude-opus-4',
            ],
        });
        // spur 0689: workspace threads to --add-dir so headless relative writes
        // land in the project tree instead of agy's scratch dir.
        expect(shim.getPromptCommand({ input: 'x', workspace: '/repo' }).args).toEqual([
            '-p',
            'x',
            '--mode',
            'accept-edits',
            '--dangerously-skip-permissions',
            '--add-dir',
            '/repo',
        ]);
        const timeoutArgs = shim.getPromptCommand({ input: 'x', timeoutMs: 1_800_000 }).args;
        expect(timeoutArgs).toContain('--print-timeout');
        expect(timeoutArgs).toContain('1800000ms');
        expect(shim.getAuthCommand()).toBeNull();
        expect(shim.getHelpCommand()).toEqual({ command: 'agy', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'agy', args: ['--version'] });
    });

    test('grok shim builds -p/-c/-m/--output-format argv (tier 1)', () => {
        const shim = getAgentShim('grok');
        expect(shim.command).toBe('grok');
        expect(shim.tier).toBe(1);
        // one-shot defaults mode text → --output-format plain
        expect(shim.getPromptCommand({ input: 'ship it' })).toEqual({
            command: 'grok',
            args: ['-p', 'ship it', '--allow', 'Write', '--allow', 'Edit', '--output-format', 'plain'],
        });
        // continue + model + json
        expect(shim.getPromptCommand({ input: 'x', continue: true, model: 'grok-build', mode: 'json' })).toEqual({
            command: 'grok',
            args: [
                '-p',
                'x',
                '--allow',
                'Write',
                '--allow',
                'Edit',
                '-c',
                '-m',
                'grok-build',
                '--output-format',
                'json',
            ],
        });
        // R8: mode text must never emit the bare format value "text"
        const textMode = shim.getPromptCommand({ input: 'y', mode: 'text' });
        expect(textMode.args).toContain('--output-format');
        expect(textMode.args).toContain('plain');
        expect(textMode.args).not.toContain('text');
        // R9: no auth-status CLI verb
        expect(shim.getAuthCommand()).toBeNull();
        expect(shim.getHelpCommand()).toEqual({ command: 'grok', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'grok', args: ['--version'] });
    });

    test('opencode shim builds run -m/--format argv with --auto (tier 1)', () => {
        const shim = getAgentShim('opencode');
        expect(shim.command).toBe('opencode');
        expect(shim.tier).toBe(1);
        // one-shot defaults mode text → no --format
        expect(shim.getPromptCommand({ input: 'ship it' })).toEqual({
            command: 'opencode',
            args: ['run', 'ship it', '--auto'],
        });
        // continue + model + json
        expect(
            shim.getPromptCommand({
                input: 'x',
                continue: true,
                model: 'opencode/glm-5.3-flash-free',
                mode: 'json',
            }),
        ).toEqual({
            command: 'opencode',
            args: ['run', 'x', '--auto', '-c', '-m', 'opencode/glm-5.3-flash-free', '--format', 'json'],
        });
        // headless opencode auto-rejects `ask` permissions, so --auto is not optional
        expect(shim.getPromptCommand({ input: 'x' }).args).toContain('--auto');
        expect(shim.getAuthCommand()).toEqual({ command: 'opencode', args: ['providers'] });
        expect(shim.getHelpCommand()).toEqual({ command: 'opencode', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'opencode', args: ['--version'] });
    });
});

describe('deprecation metadata', () => {
    test('gemini is deprecated with replacedBy antigravity-cli', () => {
        const shim = getAgentShim('gemini');
        expect(shim.deprecated).toEqual({ since: '2026-06-20', replacedBy: 'antigravity-cli' });
    });

    test('antigravity-cli carries the antigravity alias and is not itself deprecated', () => {
        const shim = getAgentShim('antigravity-cli');
        expect(shim.aliases).toContain('antigravity');
        expect(shim.aliases).toContain('agy');
        // The canonical antigravity-cli is the active successor — not deprecated.
        expect(shim.deprecated).toBeUndefined();
    });

    test('non-deprecated agents have no deprecation metadata', () => {
        for (const name of ['claude', 'codex', 'pi', 'omp', 'hermes', 'opencode', 'openclaw', 'grok'] as AgentName[]) {
            expect(getAgentShim(name).deprecated).toBeUndefined();
        }
    });
});

// ── 0447 R2/R3/R5: session-affinity capability + argv matrix ──────────────

describe('getAgentSessionCapability (0447 R2 + B8 R1/R3)', () => {
    test('omp and pi fully support resume-by-id, session-dir, stdin, structured output', () => {
        expect(getAgentSessionCapability('omp')).toEqual({
            supportsResumeById: true,
            supportsSessionDir: true,
            supportsPersistentStdin: true,
            supportsStructuredOutput: true,
            verifiedAgainst: '18.2.3',
        });
        expect(getAgentSessionCapability('pi').verifiedAgainst).toBe('0.87.1');
    });

    test('claude supports resume-by-id and structured output but no session-dir (B8 R4)', () => {
        const cap = getAgentSessionCapability('claude');
        expect(cap.supportsResumeById).toBe(true);
        expect(cap.supportsSessionDir).toBe(false);
        expect(cap.supportsStructuredOutput).toBe(true);
        // Session id is discovered from output (discoverSessionId contract), not
        // from a caller-owned session dir — the note records the ignore.
        expect(cap.note).toContain('sessionDir is ignored');
        expect(cap.verifiedAgainst).toBe('2.1.308');
    });

    test('codex resumes by id via the non-interactive `exec resume <id>` (B8 R3)', () => {
        const cap = getAgentSessionCapability('codex');
        expect(cap.supportsResumeById).toBe(true);
        expect(cap.supportsSessionDir).toBe(false);
        // R3 branch 2 (true + wired): the non-interactive resume command itself is
        // proven by the argv matrix below (`exec resume <id> <prompt>`).
        // 1278: `app-server` now serves persistent-stdin warm turns (live two-turn +
        // resume capture on 0.164.0), so the stdin gap this row used to record is closed.
        expect(cap.supportsPersistentStdin).toBe(true);
        expect(cap.verifiedAgainst).toBe('0.164.0');
    });

    test('agy and grok support resume-by-id, no session-dir', () => {
        const agy = getAgentSessionCapability('antigravity-cli');
        expect(agy.supportsResumeById).toBe(true);
        expect(agy.supportsSessionDir).toBe(false);
        expect(agy.verifiedAgainst).toMatch(/^unverified/);
        const grok = getAgentSessionCapability('grok');
        expect(grok.supportsResumeById).toBe(true);
        expect(grok.supportsSessionDir).toBe(false);
        expect(grok.verifiedAgainst).toBe('1.0.40');
    });

    test('gemini has no resume-by-id (`-r` is latest/index only) but has structured output', () => {
        const cap = getAgentSessionCapability('gemini');
        expect(cap.supportsResumeById).toBe(false);
        expect(cap.note).toContain('--list-sessions');
        expect(cap.supportsStructuredOutput).toBe(true);
    });

    test('every bundled agent has a capability entry', () => {
        for (const name of Object.keys(AGENT_SHIMS) as AgentName[]) {
            expect(getAgentSessionCapability(name)).toBeDefined();
        }
    });
});

describe('session-affinity argv matrix (0447 R3/R5)', () => {
    // Per-agent argv locks for the four precedence states: fresh, sessionDir-only,
    // sessionId+sessionDir, continue-only (legacy). R5: session* set → pin/isolate
    // path that never emits unscoped global continue/last-session.
    const cases: Array<{
        agent: AgentName;
        name: string;
        fresh: string[];
        sessionDirOnly: string[];
        sessionIdAndDir: string[];
        continueOnly: string[];
    }> = [
        {
            agent: 'omp',
            name: 'omp',
            fresh: ['--no-session', '-p', '', '--mode', 'text'],
            sessionDirOnly: ['-p', '', '--session-dir', '/run/sess', '--mode', 'text'],
            sessionIdAndDir: ['-p', '', '--session-dir', '/run/sess', '-r', 'abc123', '--mode', 'text'],
            continueOnly: ['-p', '', '-c', '--mode', 'text'],
        },
        {
            agent: 'pi',
            name: 'pi',
            fresh: ['--no-session', '-p', '', '--mode', 'text'],
            sessionDirOnly: ['-p', '', '--session-dir', '/run/sess', '--mode', 'text'],
            sessionIdAndDir: ['-p', '', '--session-dir', '/run/sess', '-r', 'abc123', '--mode', 'text'],
            continueOnly: ['-p', '', '-c', '--mode', 'text'],
        },
        {
            agent: 'claude',
            name: 'claude',
            fresh: [
                '-p',
                '',
                '--permission-mode',
                'acceptEdits',
                '--allowedTools',
                'Write',
                'Edit',
                '--output-format',
                'text',
            ],
            // sessionDir unsupported → ignored; sessionId pins via --resume
            sessionDirOnly: [
                '-p',
                '',
                '--permission-mode',
                'acceptEdits',
                '--allowedTools',
                'Write',
                'Edit',
                '--output-format',
                'text',
            ],
            sessionIdAndDir: [
                '-p',
                '',
                '--permission-mode',
                'acceptEdits',
                '--allowedTools',
                'Write',
                'Edit',
                '--resume',
                'abc123',
                '--output-format',
                'text',
            ],
            continueOnly: [
                '-p',
                '',
                '--permission-mode',
                'acceptEdits',
                '--allowedTools',
                'Write',
                'Edit',
                '--continue',
                '--output-format',
                'text',
            ],
        },
        {
            agent: 'codex',
            name: 'codex',
            fresh: ['exec', ''],
            // codex 0.154.0: non-interactive `exec resume <id> <prompt>` (B8 R3) —
            // the session pin works; sessionDir-only still degrades to fresh exec
            // (no session-dir flag).
            sessionDirOnly: ['exec', ''],
            sessionIdAndDir: ['exec', 'resume', 'abc123', ''],
            continueOnly: ['exec', 'resume', '--last'],
        },
        {
            agent: 'antigravity-cli',
            name: 'agy',
            fresh: ['-p', '', '--mode', 'accept-edits', '--dangerously-skip-permissions'],
            sessionDirOnly: ['-p', '', '--mode', 'accept-edits', '--dangerously-skip-permissions'],
            sessionIdAndDir: [
                '-p',
                '',
                '--mode',
                'accept-edits',
                '--dangerously-skip-permissions',
                '--conversation',
                'abc123',
            ],
            continueOnly: ['-p', '', '--mode', 'accept-edits', '--dangerously-skip-permissions', '--continue'],
        },
        {
            agent: 'grok',
            name: 'grok',
            fresh: ['-p', '', '--allow', 'Write', '--allow', 'Edit', '--output-format', 'plain'],
            sessionDirOnly: ['-p', '', '--allow', 'Write', '--allow', 'Edit', '--output-format', 'plain'],
            sessionIdAndDir: [
                '-p',
                '',
                '--allow',
                'Write',
                '--allow',
                'Edit',
                '--resume',
                'abc123',
                '--output-format',
                'plain',
            ],
            continueOnly: ['-p', '', '--allow', 'Write', '--allow', 'Edit', '-c', '--output-format', 'plain'],
        },
    ];

    for (const c of cases) {
        const shim = getAgentShim(c.agent);

        test(`${c.name}: fresh open emits no resume/continue flags`, () => {
            expect(shim.getPromptCommand({ input: '' }).args).toEqual(c.fresh);
        });

        test(`${c.name}: sessionDir set → isolate path, never bare global continue`, () => {
            const args = shim.getPromptCommand({ input: '', sessionDir: '/run/sess', continue: true }).args;
            expect(args).toEqual(c.sessionDirOnly);
            expect(args).not.toContain('-c');
            expect(args).not.toContain('--continue');
            expect(args).not.toContain('resume');
            expect(args).not.toContain('--last');
        });

        test(`${c.name}: sessionId+sessionDir set → pin path, never bare global continue`, () => {
            const args = shim.getPromptCommand({
                input: '',
                sessionDir: '/run/sess',
                sessionId: 'abc123',
                continue: true,
            }).args;
            expect(args).toEqual(c.sessionIdAndDir);
            expect(args).not.toContain('-c');
            expect(args).not.toContain('--continue');
            expect(args).not.toContain('--last');
        });

        test(`${c.name}: continue-only (no session fields) keeps legacy resume-last`, () => {
            // input omitted: resume-last never carries a new prompt (codex rejects one).
            expect(shim.getPromptCommand({ continue: true }).args).toEqual(c.continueOnly);
        });
    }

    test('omp/pi omit --no-session when sessionDir is set (durable open — R4)', () => {
        for (const agent of ['omp', 'pi'] as AgentName[]) {
            const args = getAgentShim(agent).getPromptCommand({ input: '', sessionDir: '/run/sess' }).args;
            expect(args).not.toContain('--no-session');
            expect(args).toContain('--session-dir');
            expect(args).toContain('/run/sess');
        }
    });

    test('omp/pi still emit --no-session on the legacy fresh path', () => {
        for (const agent of ['omp', 'pi'] as AgentName[]) {
            const args = getAgentShim(agent).getPromptCommand({ input: '' }).args;
            expect(args).toContain('--no-session');
        }
    });
});

/** Exit code dsh reports for each recorded `--json` fixture (task 0122 R3; also in the README). */
const DSH_FIXTURE_EXIT_CODES: Readonly<Record<string, number>> = {
    'completed.jsonl': 0,
    'not-completed.jsonl': 1,
};

const DSH_FIXTURES = join(import.meta.dir, '..', 'fixtures', 'dsh');

/** Parse an NDJSON fixture into its event objects, failing loudly on a non-JSON line. */
function readDshFixture(file: string): { type: string; reason?: { kind?: string } }[] {
    return readFileSync(join(DSH_FIXTURES, file), 'utf8')
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as { type: string; reason?: { kind?: string } });
}

describe('deepseek shim (task 0122 — dsh 0.2.x headless contract)', () => {
    /** Flags every headless dispatch carries, before the `--`-pinned task. */
    const PERMISSION_FLAGS = ['--permission-mode', 'workspace-write', '--approval-policy', 'never', '--'];

    test('deepseek is a known canonical id resolving to the dsh shim', () => {
        expect(isAgentName('deepseek')).toBe(true);
        expect(resolveAgentName('deepseek')).toBe('deepseek');
        const shim = getAgentShim('deepseek');
        expect(shim.name).toBe('deepseek');
        expect(shim.command).toBe('dsh');
        expect(shim.tier).toBe(1);
        expect(shim.getHelpCommand()).toEqual({ command: 'dsh', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'dsh', args: ['--version'] });
    });

    test('getPromptCommand builds the 0.2.x headless one-shot argv (R1)', () => {
        expect(getAgentShim('deepseek').getPromptCommand({ input: 'run the tests' })).toEqual({
            command: 'dsh',
            args: ['--profile', 'headless', ...PERMISSION_FLAGS, 'run the tests'],
        });
    });

    test('the task is always the last argv element, after `--` (R1)', () => {
        const shim = getAgentShim('deepseek');
        // Blank input is not validated in the shim: dsh rejects it with exit 1 before any
        // model work, so a shim-side throw would only duplicate the usage error.
        expect(shim.getPromptCommand({}).args).toEqual(['--profile', 'headless', ...PERMISSION_FLAGS, '']);
        // `--` pins the task, so a dash-leading prompt is never reparsed as a dsh flag.
        expect(shim.getPromptCommand({ input: '-x' }).args).toEqual([
            '--profile',
            'headless',
            ...PERMISSION_FLAGS,
            '-x',
        ]);
    });

    test('emits --json only for mode: json (R2)', () => {
        const shim = getAgentShim('deepseek');
        expect(shim.getPromptCommand({ input: 'x', mode: 'json' }).args).toEqual([
            '--profile',
            'headless',
            '--json',
            ...PERMISSION_FLAGS,
            'x',
        ]);
        expect(shim.getPromptCommand({ input: 'x', mode: 'text' }).args).toEqual([
            '--profile',
            'headless',
            ...PERMISSION_FLAGS,
            'x',
        ]);
        expect(shim.getPromptCommand({ input: 'x' }).args).toEqual(['--profile', 'headless', ...PERMISSION_FLAGS, 'x']);
    });

    test('sessionId resumes with the permission flags repeated; the rest still degrades (R4)', () => {
        const shim = getAgentShim('deepseek');
        expect(shim.getPromptCommand({ input: 'fix the bug', sessionId: 's1' })).toEqual({
            command: 'dsh',
            args: ['--profile', 'headless', '--session-id', 's1', ...PERMISSION_FLAGS, 'fix the bug'],
        });
        const fresh = { command: 'dsh', args: ['--profile', 'headless', ...PERMISSION_FLAGS, 'fix the bug'] };
        // `continue` alone and `sessionDir` alone have no dsh flag — both stay a fresh dispatch.
        expect(shim.getPromptCommand({ input: 'fix the bug', continue: true })).toEqual(fresh);
        expect(shim.getPromptCommand({ input: 'fix the bug', sessionDir: '/tmp/s' })).toEqual(fresh);
        expect(shim.getPromptCommand({ input: 'fix the bug', model: 'deepseek-chat' })).toEqual(fresh);
        expect(shim.getPromptCommand({ input: 'fix the bug', workspace: '/w', timeoutMs: 1000 })).toEqual(fresh);
    });

    test('getAuthCommand is null and no credential is read (R6)', () => {
        expect(getAgentShim('deepseek').getAuthCommand()).toBeNull();
        // Availability stays the plain version probe; help stays `dsh --help`.
        expect(getAgentShim('deepseek').getVersionCommand()).toEqual({ command: 'dsh', args: ['--version'] });
    });

    test('the capability row reflects the verified dsh version (R5)', () => {
        const capability = getAgentSessionCapability('deepseek');
        expect(capability).toEqual({
            supportsResumeById: true,
            supportsSessionDir: false,
            supportsPersistentStdin: false,
            supportsStructuredOutput: true,
            verifiedAgainst: '0.2.2-rc.1',
            note: expect.any(String),
        });
        // Each remaining `false` must be explained, not merely declared.
        const note = (capability.note ?? '').toLowerCase();
        expect(note).toContain('sessiondir');
        expect(note).toContain('stdin');
    });

    test('a recorded fixture ties exit 0 to a completed final reason (R3)', () => {
        const readme = readFileSync(join(DSH_FIXTURES, 'README.md'), 'utf8');
        for (const [file, exitCode] of Object.entries(DSH_FIXTURE_EXIT_CODES)) {
            const finals = readDshFixture(file).filter((event) => event.type === 'final');
            const completedFinal = finals.some((event) => event.reason?.kind === 'completed');
            // The contract: exit 0 ⇔ the run ended with a completed final turn/end.
            expect({ file, completed: completedFinal }).toEqual({ file, completed: exitCode === 0 });
            // The README carries the same exit code the test asserts — no drift between them.
            expect(readme).toContain(`\`${file}\` — exit **${exitCode}**`);
        }
    });

    // B8 R1/R2/R5: every AgentName resolves a complete, verified record — shape,
    // boolean enum, non-empty version provenance, and an explained `false`.
    describe('AgentSessionCapability matrix (B8 R5)', () => {
        const REQUIRED_BOOLEAN_FIELDS = [
            'supportsResumeById',
            'supportsSessionDir',
            'supportsPersistentStdin',
            'supportsStructuredOutput',
        ] as const;

        test('every agent resolves a complete record (shape + enum + provenance)', () => {
            for (const name of Object.keys(AGENT_SHIMS) as AgentName[]) {
                const cap = getAgentSessionCapability(name);
                for (const field of REQUIRED_BOOLEAN_FIELDS) {
                    expect(typeof cap[field]).toBe('boolean');
                    expect([true, false]).toContain(cap[field]);
                }
                expect(typeof cap.verifiedAgainst).toBe('string');
                expect(cap.verifiedAgainst.length).toBeGreaterThan(0);
            }
        });

        test('every `false` is explained by a non-empty note (no silent degradation)', () => {
            for (const name of Object.keys(AGENT_SHIMS) as AgentName[]) {
                const cap = getAgentSessionCapability(name);
                const hasFalse = REQUIRED_BOOLEAN_FIELDS.some((field) => !cap[field]);
                if (hasFalse) {
                    expect(cap.note).toBeDefined();
                    expect(cap.note?.length ?? 0).toBeGreaterThan(0);
                }
            }
        });

        test('unverified rows never carry a fabricated CLI version', () => {
            for (const name of Object.keys(AGENT_SHIMS) as AgentName[]) {
                const cap = getAgentSessionCapability(name);
                if (cap.verifiedAgainst.startsWith('unverified')) {
                    expect(cap.note).toBeDefined();
                } else {
                    // Real rows carry the probed CLI version (e.g. `2.1.274`)
                    // or fm's pinned FoundationModels build identifier (task 0083).
                    expect(cap.verifiedAgainst).toMatch(/^\d|^[A-Za-z-]+\d/);
                }
            }
        });
    });
});

describe('persistent-stdin dispatch (feature B8 upstream)', () => {
    test('pi/omp persistent argv: no -p positional, rpc mode, durable session flags kept', () => {
        for (const name of ['pi', 'omp'] as const) {
            const shim = getAgentShim(name);
            // Persistent with pinned session — no --no-session, no -c, rpc wins over mode.
            expect(
                shim.getPromptCommand({
                    persistentStdin: true,
                    mode: 'json',
                    sessionId: 's1',
                    sessionDir: '/tmp/sd',
                    model: 'm',
                }),
            ).toEqual({
                command: name,
                args: ['--session-dir', '/tmp/sd', '-r', 's1', '--model', 'm', '--mode', 'rpc'],
            });
            // Persistent without session: no --no-session, no -c, no input echo.
            expect(shim.getPromptCommand({ persistentStdin: true }).args).toEqual(['--mode', 'rpc']);
        }
    });

    test('claude persistent argv: stream-json input on the print path, no prompt positional', () => {
        const shim = getAgentShim('claude');
        expect(
            shim.getPromptCommand({
                persistentStdin: true,
                input: 'ignored-in-persistent',
                sessionId: 's1',
                model: 'opus',
            }),
        ).toEqual({
            command: 'claude',
            args: [
                '-p',
                '--input-format',
                'stream-json',
                '--permission-mode',
                'acceptEdits',
                '--allowedTools',
                'Write',
                'Edit',
                '--resume',
                's1',
                '--model',
                'opus',
                '--output-format',
                'stream-json',
            ],
        });
    });

    test('persistentStdinProtocol framing produces single-line JSON prompts', () => {
        const piFrame = getAgentShim('pi').persistentStdinProtocol?.frame;
        expect(JSON.parse(piFrame?.('say ok') ?? '')).toEqual({ type: 'prompt', message: 'say ok' });
        expect(piFrame?.('line1\nline2').endsWith('\n')).toBe(true);

        const claudeFrame = getAgentShim('claude').persistentStdinProtocol?.frame;
        expect(JSON.parse(claudeFrame?.('hi') ?? '')).toEqual({
            type: 'user',
            message: { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        });

        // omp shares the pi rpc dialect; shims without wiring expose no protocol.
        expect(getAgentShim('omp').persistentStdinProtocol?.frame).toBe(piFrame);
        expect(getAgentShim('codex').persistentStdinProtocol).toBeUndefined();
    });

    test('persistentStdin capability rows stay honest about wired shims', () => {
        for (const name of ['pi', 'omp', 'claude'] as const) {
            expect(getAgentSessionCapability(name)?.supportsPersistentStdin).toBe(true);
            expect(getAgentShim(name).persistentStdinProtocol).toBeDefined();
        }
    });
});

describe('fm shim (task 0083)', () => {
    test('fm is a known canonical id resolving to itself', () => {
        expect(isAgentName('fm')).toBe(true);
        expect(resolveAgentName('fm')).toBe('fm');
        const shim = getAgentShim('fm');
        expect(shim.name).toBe('fm');
        expect(shim.command).toBe('fm');
        expect(shim.tier).toBe(1);
        expect(shim.getHelpCommand()).toEqual({ command: 'fm', args: ['--help'] });
    });

    test('version probe is `what -q /usr/bin/fm` (no --version flag exists)', () => {
        expect(getAgentShim('fm').getVersionCommand()).toEqual({
            command: 'what',
            args: ['-q', '/usr/bin/fm'],
        });
    });

    test('auth probe is the system-model availability check', () => {
        expect(getAgentShim('fm').getAuthCommand()).toEqual({
            command: 'fm',
            args: ['available', '--model', 'system'],
        });
    });

    test('getPromptCommand builds the headless one-shot respond argv', () => {
        expect(getAgentShim('fm').getPromptCommand({ input: 'hello' })).toEqual({
            command: 'fm',
            args: ['respond', '--no-stream', '--', 'hello'],
        });
    });

    test('model pins via -m before session flags; mode is ignored (no schema to pass)', () => {
        const shim = getAgentShim('fm');
        expect(shim.getPromptCommand({ input: 'hi', model: 'fast' }).args).toEqual([
            'respond',
            '--no-stream',
            '-m',
            'fast',
            '--',
            'hi',
        ]);
        expect(shim.getPromptCommand({ input: 'hi', mode: 'json' }).args).toEqual([
            'respond',
            '--no-stream',
            '--',
            'hi',
        ]);
    });

    test('session argv: sessionId+sessionDir resumes and saves back to <dir>/<id>.json', () => {
        expect(
            getAgentShim('fm').getPromptCommand({ input: 'again', sessionId: 's1', sessionDir: '/run/sess' }).args,
        ).toEqual([
            'respond',
            '--no-stream',
            '--resume',
            '/run/sess/s1.json',
            '--save-transcript',
            '/run/sess/s1.json',
            '--',
            'again',
        ]);
    });

    test('session argv: sessionId without sessionDir uses <id>.json in the working directory', () => {
        expect(getAgentShim('fm').getPromptCommand({ input: 'q', sessionId: 's2' }).args).toEqual([
            'respond',
            '--no-stream',
            '--resume',
            's2.json',
            '--save-transcript',
            's2.json',
            '--',
            'q',
        ]);
    });

    test('session argv: sessionDir only opens a fresh session at <dir>/fm-session.json', () => {
        expect(getAgentShim('fm').getPromptCommand({ input: 'q', sessionDir: '/run/sess' }).args).toEqual([
            'respond',
            '--no-stream',
            '--save-transcript',
            '/run/sess/fm-session.json',
            '--',
            'q',
        ]);
    });

    test('session argv: neither set emits no transcript flags; continue alone degrades to fresh', () => {
        const shim = getAgentShim('fm');
        const fresh = shim.getPromptCommand({ input: 'q' });
        expect(fresh.args).not.toContain('--resume');
        expect(fresh.args).not.toContain('--save-transcript');
        expect(shim.getPromptCommand({ input: 'q', continue: true })).toEqual(fresh);
    });

    test('textOnly is declared on fm and on no other shim', () => {
        for (const name of Object.keys(AGENT_SHIMS) as AgentName[]) {
            expect(getAgentShim(name).textOnly ?? false).toBe(name === 'fm');
        }
    });

    test('fm is excluded from auto-selection lists and appended last in DISPLAY_ORDER (R5)', () => {
        expect(TIER1_PRIORITY).not.toContain('fm');
        expect(TIER2_AGENTS.has('fm')).toBe(false);
        expect(DISPLAY_ORDER.at(-1)).toBe('fm');
        for (const name of TIER1_PRIORITY) expect(name).not.toBe('fm');
    });

    test('capability row: resume-by-id + session-dir, no stdin, no structured output (R7)', () => {
        expect(getAgentSessionCapability('fm')).toEqual({
            supportsResumeById: true,
            supportsSessionDir: true,
            supportsPersistentStdin: false,
            supportsStructuredOutput: false,
            verifiedAgainst: 'FoundationModels-2.0.68.1.402',
            note: expect.stringContaining('--schema'),
        });
        const note = getAgentSessionCapability('fm').note ?? '';
        expect(note).toContain('stdin');
        expect(note).toContain('--schema');
    });

    test('input travels after a -- separator so dash-leading prompts stay positional (task 0086 R4)', () => {
        for (const hostile of ['--help', '-n', '-']) {
            const { args } = getAgentShim('fm').getPromptCommand({ input: hostile });
            expect(args.at(-1)).toBe(hostile);
            expect(args.at(-2)).toBe('--');
        }
    });

    test('hostile sessionIds are rejected before they reach a path (task 0086 R15)', () => {
        const shim = getAgentShim('fm');
        for (const hostile of ['../evil', 'a/../../etc', '..dots', 'with space', "quote'.json", '.hidden']) {
            expect(() => shim.getPromptCommand({ input: 'q', sessionId: hostile })).toThrow();
        }
        // Legal ids still build the transcript path.
        expect(shim.getPromptCommand({ input: 'q', sessionId: 'abc.123-4_x' }).args).toContain('abc.123-4_x.json');
    });
});

describe('gemini-api shim', () => {
    test('registers as canonical tier-1 agent with gemini-api-cli alias', () => {
        expect(resolveAgentName('gemini-api')).toBe('gemini-api');
        expect(resolveAgentName('gemini-api-cli')).toBe('gemini-api');
        expect(TIER1_PRIORITY).toContain('gemini-api');
        expect(DISPLAY_ORDER).toContain('gemini-api');
        expect(DISPLAY_ORDER.at(-1)).toBe('fm');

        const shim = getAgentShim('gemini-api');
        expect(shim.command).toBe('gemini-api');
        expect(shim.tier).toBe(1);
        expect(shim.textOnly).toBeUndefined();
    });

    test('builds help, version, and auth commands', () => {
        const shim = getAgentShim('gemini-api');
        expect(shim.getHelpCommand()).toEqual({ command: 'gemini-api', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'gemini-api', args: ['--version'] });
        expect(shim.getAuthCommand()).toEqual({ command: 'gemini-api', args: ['whoami', '-o', 'json'] });
    });

    test('builds prompt command for text and json modes with model and sessionId', () => {
        const shim = getAgentShim('gemini-api');
        expect(shim.getPromptCommand({ input: 'hello' })).toEqual({
            command: 'gemini-api',
            args: ['agent', 'run', '--no-interactive', '--output-format', 'pretty', '--', 'hello'],
        });
        expect(
            shim.getPromptCommand({
                input: '--help',
                mode: 'json',
                model: 'gemini-4-hydrogen',
                sessionId: 'v1_abc',
            }),
        ).toEqual({
            command: 'gemini-api',
            args: [
                'agent',
                'run',
                '--no-interactive',
                '--stream=false',
                '--output-format',
                'json',
                '--previous-interaction-id',
                'v1_abc',
                '--model',
                'gemini-4-hydrogen',
                '--',
                '--help',
            ],
        });
    });

    test('capability row reflects verified gemini-api 0.5.0 surface', () => {
        expect(getAgentSessionCapability('gemini-api')).toEqual({
            supportsResumeById: true,
            supportsSessionDir: false,
            supportsPersistentStdin: false,
            supportsStructuredOutput: true,
            verifiedAgainst: '0.5.0',
            note: expect.stringContaining('--previous-interaction-id'),
        });
    });
});

describe('fx shim', () => {
    test('registers as canonical tier-1 agent before fm in DISPLAY_ORDER', () => {
        expect(resolveAgentName('fx')).toBe('fx');
        expect(TIER1_PRIORITY).toContain('fx');
        expect(DISPLAY_ORDER).toContain('fx');
        expect(DISPLAY_ORDER.at(-1)).toBe('fm');

        const shim = getAgentShim('fx');
        expect(shim.command).toBe('fx');
        expect(shim.tier).toBe(1);
        expect(shim.textOnly).toBeUndefined();
    });

    test('builds help, version, and auth commands', () => {
        const shim = getAgentShim('fx');
        expect(shim.getHelpCommand()).toEqual({ command: 'fx', args: ['--help'] });
        expect(shim.getVersionCommand()).toEqual({ command: 'fx', args: ['--version'] });
        expect(shim.getAuthCommand()).toEqual({ command: 'fx', args: ['status', '--json'] });
    });

    test('builds prompt command for text, json, model, sessionId, continue, and dash-leading input', () => {
        const shim = getAgentShim('fx');
        expect(shim.getPromptCommand({ input: '--help' })).toEqual({
            command: 'fx',
            args: ['ask', '--auto', '--', '--help'],
        });
        expect(shim.getPromptCommand({ input: 'hi', continue: true })).toEqual({
            command: 'fx',
            args: ['ask', '--auto', '--resume', 'last', '--', 'hi'],
        });
        expect(shim.getPromptCommand({ input: 'hi', sessionDir: '/tmp/ignored', continue: true })).toEqual({
            command: 'fx',
            args: ['ask', '--auto', '--', 'hi'],
        });
        expect(
            shim.getPromptCommand({
                input: 'hi',
                mode: 'json',
                model: 'openai/gpt-5.2',
                sessionId: 'sess-1',
                sessionDir: '/tmp/ignored',
                continue: true,
            }),
        ).toEqual({
            command: 'fx',
            args: ['ask', '--auto', '--json', '--model', 'openai/gpt-5.2', '--resume', 'sess-1', '--', 'hi'],
        });
    });

    test('capability row reflects verified fx 0.0.20 surface', () => {
        expect(getAgentSessionCapability('fx')).toEqual({
            supportsResumeById: true,
            supportsSessionDir: false,
            supportsPersistentStdin: false,
            supportsStructuredOutput: true,
            verifiedAgainst: '0.0.20',
            note: expect.stringContaining('sessionDir'),
        });
    });
});
