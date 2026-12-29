import { describe, expect, test } from 'bun:test';
import {
    AGY_FIELD_MAP,
    AGY_SCHEMA,
    agySplit,
    argsDigest,
    CLAUDE_FIELD_MAP,
    CLAUDE_SCHEMA,
    CODEX_FIELD_MAP,
    CODEX_SCHEMA,
    claudeSplit,
    claudeToolResultTiming,
    codexSplit,
    GEMINI_FIELD_MAP,
    GEMINI_SCHEMA,
    GROK_FIELD_MAP,
    GROK_SCHEMA,
    geminiSplit,
    grokSplit,
    maybeArgsRaw,
    OMP_FIELD_MAP,
    OMP_SCHEMA,
    ompSplit,
    PI_FIELD_MAP,
    PI_SCHEMA,
    piSplit,
    sessionIdFromSourcePath,
    stableFieldShape,
} from '../src/mappers';
import type { SplitEntry } from '../src/types';

// ---------------------------------------------------------------------------
// Shared utilities (exercised through split functions)
// ---------------------------------------------------------------------------

describe('stableFieldShape', () => {
    test('is order-independent', () => {
        expect(stableFieldShape({ b: 1, a: 2 })).toBe(stableFieldShape({ a: 2, b: 1 }));
    });

    test('lowercases keys', () => {
        expect(stableFieldShape({ Foo: 1, bar: 2 })).toBe('bar+foo');
    });

    test('joins with +', () => {
        expect(stableFieldShape({ z: 1, a: 2, m: 3 })).toBe('a+m+z');
    });
});

// ---------------------------------------------------------------------------
// claudeSplit
// ---------------------------------------------------------------------------

describe('claudeSplit', () => {
    test('emits a message entry for a basic user message', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hello',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.record_type).toBe('user');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('emits message + tool_call entries for assistant with tool_use blocks', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [
                { type: 'text', text: 'running bash' },
                { type: 'tool_use', name: 'Bash', input: { command: 'ls -la' } },
                { type: 'tool_use', name: 'Read', input: { path: '/tmp/x' } },
            ],
        });
        expect(entries).toHaveLength(3);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[2]?.targetTable).toBe('history_tool_call');
        // Tool entries reference the message index
        expect(entries[1]?.record._messageSplitIndex).toBe(0);
        expect(entries[2]?.record._messageSplitIndex).toBe(0);
        // args_digest is sha256 hex, not raw args
        expect(entries[1]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
        expect(entries[1]?.record.args_digest).not.toContain('ls -la');
        expect(entries[2]?.record.tool_name).toBe('Read');
    });

    test('does not emit tool calls for user messages', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ type: 'tool_use', name: 'Bash', input: {} }],
        });
        // tool_use in user message should be ignored
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
    });

    test('handles turn_duration subtype', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'assistant',
            subtype: 'turn_duration',
            timestamp: '2026-08-07T00:00:00.000Z',
            durationMs: 1234,
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('system');
        expect(entries[0]?.record.record_type).toBe('turn_duration');
        expect(entries[0]?.record.disposition).toBe('meta');
        expect(entries[0]?.record.duration_ms).toBe(1234);
    });

    test('handles attachment type', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'attachment',
            timestamp: '2026-08-07T00:00:00.000Z',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('attachment');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('handles file-history type', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'file-history-some-file',
            timestamp: '2026-08-07T00:00:00.000Z',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('maps conversation_uuid as fallback session id', () => {
        const entries = claudeSplit({
            conversation_uuid: 'conv-abc',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.session_id).toBe('conv-abc');
    });

    test('falls back to unknown session id', () => {
        const entries = claudeSplit({
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.session_id).toBe('unknown');
    });

    test('uses messageIndex as seq fallback', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'user',
            messageIndex: 5,
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.seq).toBe(5);
    });

    test('extracts usage from raw fields and nested usage object', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            inputTokens: 100,
            outputTokens: 50,
            usage: { cacheReadTokens: 10, cache_write_tokens: 5 },
            model: 'claude-3-5-sonnet',
        });
        expect(entries[0]?.record.input_tokens).toBe(100);
        expect(entries[0]?.record.output_tokens).toBe(50);
        expect(entries[0]?.record.cache_read_tokens).toBe(10);
        expect(entries[0]?.record.cache_write_tokens).toBe(5);
        // computeCost: (100*3 + 50*15) / 1_000_000 = 0.00105
        expect(entries[0]?.record.cost_usd).toBeCloseTo(0.00105, 8);
    });

    // R5 (task 0559): launch provenance is the import host's fact (run→session mapping);
    // the mapper can never derive it from the session file, so a /spur cwd imports as
    // ambient like anything else — the host corrects mapped sessions after import.
    test('a /spur cwd does not imply spur-run (provenance is host-derived)', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            cwd: '/home/user/projects/spur-work',
            content: 'hi',
        });
        expect(entries[0]?.record.provenance).toBe('ambient');
    });

    test('ambient provenance when cwd is absent', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.provenance).toBe('ambient');
    });

    test('args_digest handles numeric values in tool arguments', () => {
        const entries = claudeSplit({
            sessionId: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ type: 'tool_use', name: 'Edit', input: { line: 42, count: 100 } }],
        });
        const tool = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(tool?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
    });

    test('joins multiple text content blocks with newlines', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [
                { type: 'text', text: 'first part' },
                { type: 'text', text: 'second part' },
            ],
        });
        expect(entries[0]?.record.content_text).toBe('first part\nsecond part');
    });

    test('no content_text when content is not text blocks', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ type: 'tool_use', name: 'Bash', input: {} }],
        });
        expect(entries[0]?.record.content_text).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// piSplit
// ---------------------------------------------------------------------------

describe('piSplit', () => {
    test('emits a message entry for a basic record', () => {
        const entries = piSplit({
            id: 'sess-1',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hello',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('manage_todo_list tool call retains args_raw (task 0578 R3)', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [
                { text: 'planning' },
                { type: 'toolCall', id: 'tc-1', name: 'manage_todo_list', input: { todos: [{ content: 'pi step' }] } },
            ],
        });
        const todo = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(todo?.record.tool_name).toBe('manage_todo_list');
        expect(String(todo?.record.args_raw)).toContain('pi step');
    });

    test('maps cost.total to cost_usd', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
            message: { usage: { input: 10, output: 5 }, cost: { total: 0.0123 } },
        });
        expect(entries[0]?.record.cost_usd).toBe(0.0123);
        expect(entries[0]?.record.input_tokens).toBe(10);
        expect(entries[0]?.record.output_tokens).toBe(5);
    });

    test('extracts usage from message.usage for non-Claude models', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
            message: { usage: { input: 20, output: 10 } },
        });
        // computeCost with non-Claude rates: (20*1 + 10*5) / 1_000_000
        expect(entries[0]?.record.cost_usd).toBeCloseTo(0.00007, 8);
    });

    test('prefers the cost pi records in usage.cost over the flat estimate, zero included', () => {
        const cost = (total: number) =>
            piSplit({
                type: 'message',
                timestamp: '2026-12-26T00:00:00.000Z',
                message: { role: 'assistant', model: 'glm-5.3', usage: { input: 20, output: 10, cost: { total } } },
            })[0]?.record.cost_usd;
        expect(cost(0.0042)).toBe(0.0042);
        expect(cost(0)).toBe(0);
    });

    test('a subagent usage summary carries no tokens or cost: the child session already counts them', () => {
        const usage = { input: 59308, output: 12876, cacheRead: 658432, cacheWrite: 7, cost: { total: 0.0186 } };
        const timestamp = '2026-12-26T03:38:17.271Z';
        const summaries = [
            { type: 'usage', kind: 'subagent', model: 'deepseek/deepseek-v4.1-flash', timestamp, usage },
            { type: 'message', timestamp, message: { role: 'toolResult', toolName: 'subagent_wait', usage } },
        ];
        for (const raw of summaries) {
            expect(piSplit(raw)[0]?.record).toMatchObject({
                input_tokens: null,
                output_tokens: null,
                cache_read_tokens: null,
                cache_write_tokens: null,
                cost_usd: null,
            });
        }
        // Any other standalone usage record is a real model call and still counts.
        expect(piSplit({ type: 'usage', kind: 'other', timestamp, usage })[0]?.record.input_tokens).toBe(59308);
    });

    test('accepts bare record (not wrapped in message)', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            text: 'direct text',
        });
        expect(entries[0]?.record.content_text).toBe('direct text');
    });

    test('emits tool calls from content blocks with toolCall', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ text: 'running' }, { toolCall: { name: 'run_command', input: { cmd: 'ls' } } }],
        });
        expect(entries).toHaveLength(2);
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('run_command');
        expect(entries[1]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
    });

    test('does not emit tool calls for user messages', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ toolCall: { name: 'run', arguments: {} } }],
        });
        expect(entries).toHaveLength(1);
    });

    test('falls back to unknown session id', () => {
        const entries = piSplit({
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.session_id).toBe('unknown');
    });

    test('handles unknown type by clamping to unknown role', () => {
        const entries = piSplit({
            id: 'sess',
            type: 'weird_type',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.role).toBe('unknown');
        expect(entries[0]?.record.record_type).toBe('weird_type');
    });

    test('new recordType envelope: session from source file, epoch ts converted, top-level text', () => {
        const entries = piSplit(
            {
                recordType: 'message',
                role: 'user',
                text: 'hello new shape',
                ts: 1786937383758,
                message: { role: 'user', content: 'hello new shape' },
            },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 3, splitIndex: 0 },
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.session_id).toBe('sp-session');
        expect(entries[0]?.record.seq).toBe(3);
        expect(entries[0]?.record.ts).toBe('2026-08-17T03:29:43.758Z');
        expect(entries[0]?.record.content_text).toBe('hello new shape');
        expect(entries[0]?.record.role).toBe('user');
    });

    test('new recordType envelope: record_type preserves original recordType value', () => {
        const entries = piSplit(
            {
                recordType: 'message',
                role: 'assistant',
                text: 'working',
                ts: 1786937383758,
                message: { role: 'assistant', content: [{ type: 'text', text: 'working' }] },
            },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 4, splitIndex: 0 },
        );
        expect(entries[0]?.record.record_type).toBe('message');
    });

    test('toolResult role maps to user', () => {
        const entries = piSplit(
            {
                type: 'toolResult',
                id: 'event-9',
                timestamp: '2026-08-07T00:00:00.000Z',
                message: { role: 'toolResult', content: [{ type: 'text', text: 'command output' }] },
            },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 5, splitIndex: 0 },
        );
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.content_text).toBe('command output');
    });

    test('bashExecution role maps to user', () => {
        const entries = piSplit(
            {
                type: 'bashExecution',
                timestamp: '2026-08-07T00:00:00.000Z',
                message: { role: 'bashExecution', content: [{ type: 'text', text: 'stdout' }] },
            },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 6, splitIndex: 0 },
        );
        expect(entries[0]?.record.role).toBe('user');
    });

    test('flat toolCall block emits tool call with call_id', () => {
        const entries = piSplit(
            {
                type: 'assistant',
                id: 'event-10',
                timestamp: '2026-08-07T00:00:00.000Z',
                message: {
                    role: 'assistant',
                    content: [{ type: 'toolCall', id: 'call-77', name: 'read', arguments: { path: '/x' } }],
                },
            },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 7, splitIndex: 0 },
        );
        expect(entries).toHaveLength(2);
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.call_id).toBe('call-77');
    });

    test('meta types collapse to one meta row keyed by source session', () => {
        const entries = piSplit(
            { type: 'session_info', id: 'unique-event-1', timestamp: '2026-08-07T00:00:00.000Z' },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 8, splitIndex: 0 },
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('session_info');
        expect(entries[0]?.record.session_id).toBe('sp-session');
    });

    test('custom.* types collapse to meta', () => {
        const entries = piSplit(
            { type: 'custom.session-tag', id: 'unique-event-2', timestamp: '2026-08-07T00:00:00.000Z' },
            { source: 'pi', sourceFile: '/sessions/abc/sp-session.jsonl', sourceLine: 9, splitIndex: 0 },
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('custom.session-tag');
        expect(entries[0]?.record.session_id).toBe('sp-session');
    });
});

// ---------------------------------------------------------------------------
// ompSplit
// ---------------------------------------------------------------------------

describe('ompSplit', () => {
    test('emits a message entry for a basic record', () => {
        const entries = ompSplit({
            id: 'sess-1',
            type: 'user',
            ts: '2026-08-07T00:00:00.000Z',
            content: 'hello',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('skips metadata event types as meta disposition', () => {
        for (const metaType of [
            'title',
            'title_change',
            'service_tier_change',
            'ttsr_injection',
            'session_init',
            'compaction',
        ]) {
            const entries = ompSplit({
                id: 'sess-1',
                type: metaType,
                ts: '2026-08-07T00:00:00.000Z',
            });
            expect(entries).toHaveLength(1);
            expect(entries[0]?.record.role).toBe('meta');
            expect(entries[0]?.record.record_type).toBe(metaType);
            expect(entries[0]?.record.disposition).toBe('meta');
            expect(entries[0]?.record.provenance).toBe('ambient');
        }
    });

    test('extracts usage from message.usage', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'assistant',
            ts: '2026-08-07T00:00:00.000Z',
            content: 'hi',
            message: { usage: { input: 30, output: 15, cacheRead: 5, cacheWrite: 3 } },
        });
        expect(entries[0]?.record.input_tokens).toBe(30);
        expect(entries[0]?.record.output_tokens).toBe(15);
        expect(entries[0]?.record.cache_read_tokens).toBe(5);
        expect(entries[0]?.record.cache_write_tokens).toBe(3);
    });

    test('emits tool calls from content blocks with toolCall', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'assistant',
            ts: '2026-08-07T00:00:00.000Z',
            content: [{ text: 'working' }, { toolCall: { name: 'Bash', input: { cmd: 'ls' } } }],
        });
        expect(entries).toHaveLength(2);
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('Bash');
    });

    test('todo_write tool call retains args_raw (task 0578 R3)', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'assistant',
            ts: '2026-08-07T00:00:00.000Z',
            content: [
                { text: 'planning' },
                {
                    toolCall: {
                        name: 'todo_write',
                        input: { todos: [{ id: '1', content: 'step', status: 'pending' }] },
                    },
                },
            ],
        });
        const todo = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(todo?.record.args_raw).toBeDefined();
        expect(String(todo?.record.args_raw)).toContain('step');
    });

    test('non-todo tool call retains args_raw (task 0064)', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'assistant',
            ts: '2026-08-07T00:00:00.000Z',
            content: [{ toolCall: { name: 'Bash', input: { command: 'ls' } } }],
        });
        const bash = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(bash?.record.args_raw).toBe('ls');
    });

    test('does not emit tool calls for user messages', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'user',
            ts: '2026-08-07T00:00:00.000Z',
            content: [{ toolCall: { name: 'Bash', arguments: {} } }],
        });
        expect(entries).toHaveLength(1);
    });

    test('prefers the cost omp records in usage.cost over the flat estimate, zero included', () => {
        const usage = (total: number) => ({ input: 143, output: 1024, cost: { total } });
        const timestamp = '2026-12-26T00:00:00.000Z';
        for (const total of [0.00053345, 0]) {
            const reply = {
                type: 'message',
                timestamp,
                message: { role: 'assistant', model: 'x', usage: usage(total) },
            };
            const standalone = { type: 'model_usage', timestamp, model: 'x', usage: usage(total) };
            expect(ompSplit(reply)[0]?.record.cost_usd).toBe(total);
            expect(ompSplit(standalone)[0]?.record.cost_usd).toBe(total);
        }
    });

    test('uses raw.cost.total when message.cost is absent', () => {
        const entries = ompSplit({
            id: 'sess',
            type: 'assistant',
            ts: '2026-08-07T00:00:00.000Z',
            content: 'hi',
            cost: { total: 0.005 },
        });
        expect(entries[0]?.record.cost_usd).toBe(0.005);
    });

    test('current envelope: type=message reads role/content/model/usage/cost/duration from raw.message', () => {
        const context = { source: 'omp', sourceFile: '/sessions/sess-a.jsonl', sourceLine: 7, splitIndex: 0 };
        const entries = ompSplit(
            {
                type: 'message',
                id: 'event-1',
                timestamp: '2026-08-07T00:00:00.000Z',
                message: {
                    role: 'assistant',
                    model: 'claude-x',
                    duration: 1250,
                    content: [
                        { type: 'text', text: 'working' },
                        { type: 'toolCall', id: 'tc-1', name: 'Bash', arguments: { cmd: 'ls' } },
                    ],
                    usage: { input: 30, output: 15, cacheRead: 5, cacheWrite: 3 },
                    cost: { total: 0.005 },
                },
            },
            context,
        );
        expect(entries).toHaveLength(2);
        const message = entries[0];
        const tool = entries[1];
        // Session key + sequence come from the source file, never the unique event id.
        expect(message?.targetTable).toBe('history_message');
        expect(message?.record.session_id).toBe('sess-a');
        expect(message?.record.seq).toBe(7);
        expect(message?.record.role).toBe('assistant');
        expect(message?.record.model).toBe('claude-x');
        expect(message?.record.duration_ms).toBe(1250);
        expect(message?.record.input_tokens).toBe(30);
        expect(message?.record.output_tokens).toBe(15);
        expect(message?.record.cache_read_tokens).toBe(5);
        expect(message?.record.cache_write_tokens).toBe(3);
        expect(message?.record.cost_usd).toBe(0.005);
        expect(message?.record.content_text).toBe('working');
        // Exactly one tool-call row for the flat toolCall block.
        expect(tool?.targetTable).toBe('history_tool_call');
        expect(tool?.record.session_id).toBe('sess-a');
        expect(tool?.record.seq).toBe(7);
        expect(tool?.record.tool_name).toBe('Bash');
        expect(tool?.record.args_digest).toBe(argsDigest({ cmd: 'ls' }));
    });

    test('current envelope: toolResult role comes from raw.message.role', () => {
        const context = { source: 'omp', sourceFile: '/sessions/sess-b.jsonl', sourceLine: 3, splitIndex: 0 };
        const entries = ompSplit(
            {
                type: 'message',
                id: 'event-2',
                timestamp: '2026-08-07T00:00:00.000Z',
                message: { role: 'toolResult', content: [{ type: 'toolResult', toolCallId: 'tc-1' }] },
            },
            context,
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('toolresult');
        expect(entries[0]?.record.session_id).toBe('sess-b');
        expect(entries[0]?.record.seq).toBe(3);
    });

    test('current envelope: custom.* events collapse to one meta row with the filename session key', () => {
        const context = { source: 'omp', sourceFile: '/sessions/sess-c.jsonl', sourceLine: 9, splitIndex: 0 };
        const entries = ompSplit(
            { type: 'custom.tool_execution_start', id: 'event-3', timestamp: '2026-08-07T00:00:00.000Z' },
            context,
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('custom.tool_execution_start');
        expect(entries[0]?.record.disposition).toBe('meta');
        expect(entries[0]?.record.session_id).toBe('sess-c');
        expect(entries[0]?.record.seq).toBe(9);
    });
});

// ---------------------------------------------------------------------------
// codexSplit
// ---------------------------------------------------------------------------

describe('codexSplit', () => {
    test('emits a message entry for a basic record', () => {
        const entries = codexSplit({
            session_id: 'sess-1',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: { content: 'hello' },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('handles short format (no type, with instructions)', () => {
        const entries = codexSplit({
            id: 'sess',
            timestamp: '2026-08-07T00:00:00.000Z',
            instructions: 'do something',
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('short_format');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('extracts token counts from payload.token_count', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: { token_count: { input: 100, output: 50 } },
            model: 'gpt-4',
        });
        expect(entries[0]?.record.input_tokens).toBe(100);
        expect(entries[0]?.record.output_tokens).toBe(50);
        // computeCost with non-Claude rates: (100*1 + 50*5) / 1_000_000
        expect(entries[0]?.record.cost_usd).toBeCloseTo(0.00035, 8);
    });

    test('falls back to turn_context.payload for token counts', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: { content: 'hi' },
            turn_context: { payload: { input_tokens: 200, output_tokens: 100 } },
            model: 'gpt-4',
        });
        expect(entries[0]?.record.input_tokens).toBe(200);
        expect(entries[0]?.record.output_tokens).toBe(100);
    });

    test('extracts model from raw or payload or turn_context', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: { content: 'hi' },
            turn_context: { payload: { model: 'claude-4' } },
        });
        expect(entries[0]?.record.model).toBe('claude-4');
    });

    test('emits tool calls for assistant messages with response_item function_call', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: {
                content: 'running',
                response_item: { function_call: { name: 'Bash', arguments: { cmd: 'ls' } } },
            },
        });
        expect(entries).toHaveLength(2);
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('Bash');
        expect(entries[1]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
    });

    test('emits tool calls from response_items array', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: {
                content: 'running',
                response_items: [
                    { function_call: { name: 'Bash', arguments: { cmd: 'ls' } } },
                    { function_call: { name: 'Read', arguments: { path: 'file.ts' } } },
                ],
            },
        });
        expect(entries).toHaveLength(3);
        expect(entries[1]?.record.tool_name).toBe('Bash');
        expect(entries[2]?.record.tool_name).toBe('Read');
    });

    test('emits tool calls for any role with response_item function_call', () => {
        // Codex does not filter tool calls by role — function_call is emitted regardless.
        const entries = codexSplit({
            session_id: 'sess',
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: {
                content: 'hi',
                response_item: { function_call: { name: 'Bash', arguments: {} } },
            },
        });
        expect(entries).toHaveLength(2);
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('Bash');
    });

    test('falls back to raw content when payload.content is absent', () => {
        const entries = codexSplit({
            session_id: 'sess',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: 'raw content',
            payload: {},
        });
        expect(entries[0]?.record.content_text).toBe('raw content');
    });
});

// ---------------------------------------------------------------------------
// agySplit
// ---------------------------------------------------------------------------

describe('agySplit', () => {
    test('USER_INPUT maps to user role keep', () => {
        const entries = agySplit({
            type: 'USER_INPUT',
            step_index: 1,
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'user said hello',
        });
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('user said hello');
    });

    test('PLANNER_RESPONSE maps to assistant keep with tool_calls', () => {
        const entries = agySplit({
            type: 'PLANNER_RESPONSE',
            step_index: 3,
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'plan content',
            tool_calls: [
                { name: 'run', arguments: { cmd: 'echo hi' } },
                { name: 'read', arguments: { path: 'file.ts' } },
            ],
        });
        const msg = entries.find((e) => e.targetTable === 'history_message');
        expect(msg?.record.role).toBe('assistant');
        expect(msg?.record.disposition).toBe('keep');
        expect(msg?.record.content_text).toBe('plan content');
        // Transcripts from older agy versions carry no model or usage
        expect(msg?.record.model).toBeNull();
        expect(msg?.record.input_tokens).toBeNull();
        expect(msg?.record.output_tokens).toBeNull();
        expect(msg?.record.cost_usd).toBeNull();
        // Tool calls
        const tools = entries.filter((e) => e.targetTable === 'history_tool_call');
        expect(tools).toHaveLength(2);
        expect(tools[0]?.record.tool_name).toBe('run');
        expect(tools[1]?.record.tool_name).toBe('read');
        expect(tools[0]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
    });

    test('usage is read from transcript.jsonl only, so copies of a step never multiply it', () => {
        const step = {
            type: 'PLANNER_RESPONSE',
            step_index: 6,
            created_at: '2026-12-29T22:06:40Z',
            model: 'gemini-helium-medium',
            input_tokens: 10244,
            cache_read_tokens: 32623,
            output_tokens: 196,
        };
        const logs = '/h/.gemini/antigravity-cli/brain/11111111-1111-4111-8111-111111111111/.system_generated/logs';
        const usage = (file: string) => {
            const r = agySplit(step, { source: 'agy', sourceFile: `${logs}/${file}`, sourceLine: 1, splitIndex: 0 })[0]
                ?.record;
            return [r?.model, r?.input_tokens, r?.cache_read_tokens, r?.output_tokens];
        };
        expect(usage('transcript.jsonl')).toEqual(['gemini-helium-medium', 10244, 32623, 196]);
        for (const copy of ['transcript_full.jsonl', 'chunks/transcript/00000000.jsonl']) {
            expect(usage(copy)).toEqual([null, null, null, null]);
        }
    });

    test('ERROR_MESSAGE maps to system keep', () => {
        const entries = agySplit({
            type: 'ERROR_MESSAGE',
            step_index: 2,
            created_at: '2026-08-07T00:00:00.000Z',
            message: 'something broke',
        });
        expect(entries[0]?.record.role).toBe('system');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('something broke');
    });

    test('RUN_COMMAND maps to tool keep', () => {
        const entries = agySplit({
            type: 'RUN_COMMAND',
            step_index: 4,
            created_at: '2026-08-07T00:00:00.000Z',
            command: 'ls -la',
        });
        expect(entries[0]?.record.role).toBe('tool');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('ls -la');
    });

    test('CONVERSATION_HISTORY maps to meta meta', () => {
        const entries = agySplit({
            type: 'CONVERSATION_HISTORY',
            step_index: 0,
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'history',
        });
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('GENERIC maps to meta meta', () => {
        const entries = agySplit({
            type: 'GENERIC',
            step_index: 0,
            created_at: '2026-08-07T00:00:00.000Z',
            text: 'generic event',
        });
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('empty type maps to unknown unknown', () => {
        const entries = agySplit({
            type: '',
            created_at: '2026-08-07T00:00:00.000Z',
        });
        expect(entries[0]?.record.role).toBe('unknown');
        expect(entries[0]?.record.disposition).toBe('unknown');
    });

    test('unlisted but non-empty type maps to meta meta', () => {
        const entries = agySplit({
            type: 'CUSTOM_EVENT',
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'custom',
        });
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('CODE_ACTION maps to tool keep', () => {
        const entries = agySplit({
            type: 'CODE_ACTION',
            step_index: 5,
            created_at: '2026-08-07T00:00:00.000Z',
            text: 'code diff',
        });
        expect(entries[0]?.record.role).toBe('tool');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('code diff');
    });

    test('uses conversation_id as session id fallback', () => {
        const entries = agySplit({
            conversation_id: 'conv-abc',
            type: 'USER_INPUT',
            step_index: 1,
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.session_id).toBe('conv-abc');
    });

    test('falls back to unknown session id', () => {
        const entries = agySplit({
            type: 'USER_INPUT',
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.session_id).toBe('unknown');
    });
});

// agySplit history.jsonl records (0063)
// ---------------------------------------------------------------------------

describe('agySplit history.jsonl records (0063)', () => {
    const historyContext = {
        source: 'agy',
        sourceFile: '.gemini/antigravity-cli/history.jsonl',
        sourceLine: 7,
        splitIndex: 0,
    };

    test('bare display record maps to a kept user prompt (0063 R2)', () => {
        const entries = agySplit(
            {
                display: 'Refactor the database adapter',
                timestamp: 1779224635930,
                workspace: '/Users/robin/xprojects/spur',
                conversationId: 'cb06215b-964d-4799-86d1-6ca8cb125a40',
            },
            historyContext,
        );
        expect(entries).toHaveLength(1);
        expect(entries[0]?.targetTable).toBe('history_message');
        const record = entries[0]?.record;
        expect(record?.session_id).toBe('cb06215b-964d-4799-86d1-6ca8cb125a40');
        expect(record?.role).toBe('user');
        expect(record?.disposition).toBe('keep');
        expect(record?.record_type).toBe('USER_INPUT');
        expect(record?.content_text).toBe('Refactor the database adapter');
        expect(record?.cwd).toBe('/Users/robin/xprojects/spur');
        expect(record?.seq).toBe(7);
        expect(record?.ts).toBe('2026-05-19T21:03:55.930Z');
        expect(record?.provenance).toBe('ambient');
        expect(entries.filter((entry) => entry.targetTable === 'history_tool_call')).toHaveLength(0);
    });

    test('slash_command display record keeps the producer type as record_type (0063 R2)', () => {
        const entries = agySplit(
            {
                display: '/rd3-dev-run 0125 --auto --verify',
                timestamp: 1779226019890,
                workspace: '/Users/robin/xprojects/spur',
                conversationId: 'eaad556c-d6e3-400c-af66-b819e05637a9',
                type: 'slash_command',
            },
            historyContext,
        );
        const record = entries[0]?.record;
        expect(record?.role).toBe('user');
        expect(record?.disposition).toBe('keep');
        expect(record?.record_type).toBe('slash_command');
        expect(record?.content_text).toBe('/rd3-dev-run 0125 --auto --verify');
    });

    test('shell display record is classified by the same branch, not a special case (0063 R2)', () => {
        const entries = agySplit(
            {
                display: 'git status',
                timestamp: 1779226019890,
                workspace: '/tmp/wt',
                conversationId: 'eaad556c-d6e3-400c-af66-b819e05637a9',
                type: 'shell',
            },
            historyContext,
        );
        const record = entries[0]?.record;
        expect(record?.role).toBe('user');
        expect(record?.disposition).toBe('keep');
        expect(record?.record_type).toBe('shell');
        expect(record?.content_text).toBe('git status');
    });

    test('display record without conversationId falls back to unknown session (0063 R3)', () => {
        const entries = agySplit(
            { display: 'go ahead', timestamp: 1779223942119, workspace: '/Users/robin/xprojects/spur' },
            historyContext,
        );
        expect(entries[0]?.record.session_id).toBe('unknown');
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.disposition).toBe('keep');
    });

    test('legacy transcript keeps step_index seq and null cwd (0063 R4)', () => {
        const entries = agySplit(
            {
                type: 'PLANNER_RESPONSE',
                step_index: 5,
                session_id: 'legacy-session-123',
                created_at: '2026-08-15T12:00:00.000Z',
                content: 'I will inspect the files',
                tool_calls: [{ name: 'view_file', input: { AbsolutePath: '/tmp/test.ts' } }],
            },
            historyContext,
        );
        const message = entries.find((entry) => entry.targetTable === 'history_message');
        expect(message?.record.role).toBe('assistant');
        expect(message?.record.record_type).toBe('PLANNER_RESPONSE');
        expect(message?.record.content_text).toBe('I will inspect the files');
        expect(message?.record.seq).toBe(5);
        expect(message?.record.cwd).toBeNull();
        const tools = entries.filter((entry) => entry.targetTable === 'history_tool_call');
        expect(tools).toHaveLength(1);
        expect(tools[0]?.record.tool_name).toBe('view_file');
        expect(tools[0]?.record.status).toBe('ok');
    });
});

// ---------------------------------------------------------------------------
// geminiSplit
// ---------------------------------------------------------------------------

describe('geminiSplit', () => {
    const context = {
        source: 'gemini',
        sourceFile: '/home/user/.gemini/tmp/project/chats/session-abc.jsonl',
        sourceLine: 7,
        splitIndex: 0,
    };

    test('maps user content blocks into a session-scoped message', () => {
        const entries = geminiSplit(
            {
                id: 'message-1',
                type: 'user',
                timestamp: '2026-08-07T00:00:00.000Z',
                content: [{ type: 'text', text: 'hello' }],
            },
            context,
        );
        expect(entries[0]?.record.session_id).toBe('session-abc');
        expect(entries[0]?.record.seq).toBe(7);
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('maps assistant usage, thoughts, and tool calls', () => {
        const entries = geminiSplit(
            {
                id: 'message-2',
                type: 'gemini',
                timestamp: '2026-08-07T00:00:01.000Z',
                model: 'gemini-3-flash-preview',
                content: 'Done.',
                thoughts: [{ subject: 'Plan', description: 'Inspect the source.' }],
                tokens: { input: 10, output: 4, cached: 2 },
                toolCalls: [
                    {
                        name: 'read_file',
                        args: { path: '/tmp/a' },
                        status: 'success',
                        timestamp: '2026-08-07T00:00:01.000Z',
                        result: 'contents',
                    },
                ],
            },
            context,
        );
        expect(entries).toHaveLength(2);
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[0]?.record.model).toBe('gemini-3-flash-preview');
        expect(entries[0]?.record.input_tokens).toBe(10);
        expect(entries[0]?.record.cache_read_tokens).toBe(2);
        expect(entries[0]?.record.content_text).toBe('Done.\nInspect the source.');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('read_file');
        expect(entries[1]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
        expect(entries[1]?.record.status).toBe('success');
    });

    test('maps session and state records as metadata', () => {
        const session = geminiSplit({ kind: 'main', sessionId: 'source-session', startTime: '2026-08-07' }, context);
        expect(session[0]?.record.record_type).toBe('session');
        expect(session[0]?.record.disposition).toBe('meta');

        const state = geminiSplit({ $set: { lastUpdated: '2026-08-08', summary: 'summary' } }, context);
        expect(state[0]?.record.record_type).toBe('state');
        expect(state[0]?.record.content_text).toBe('summary');
    });
});

// ---------------------------------------------------------------------------
// grokSplit
// ---------------------------------------------------------------------------

describe('grokSplit', () => {
    test('turn_completed maps to assistant', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'turn_completed',
            seq: 1,
            session_id: 'sess-1',
            usage: {
                inputTokens: 50,
                outputTokens: 25,
                cachedReadTokens: 5,
            },
            _meta: { modelId: 'grok-3' },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.record_type).toBe('turn_completed');
        expect(entries[0]?.record.input_tokens).toBe(50);
        expect(entries[0]?.record.output_tokens).toBe(25);
        expect(entries[0]?.record.cache_read_tokens).toBe(5);
        expect(entries[0]?.record.model).toBe('grok-3');
    });

    test('turn_completed with usage.modelUsage extracts model from key', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'turn_completed',
            session_id: 'sess-1',
            usage: {
                modelUsage: { 'grok-3-latest': { inputTokens: 10, outputTokens: 5 } },
            },
        });
        expect(entries[0]?.record.model).toBe('grok-3-latest');
        // inputTokens is nested inside modelUsage, not at top-level usage
        expect(entries[0]?.record.input_tokens).toBeNull();
    });

    test('tool_started emits message + tool_call', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'tool_started',
            session_id: 'sess-1',
            seq: 2,
            title: 'read_file',
            rawInput: { path: '/tmp/x' },
        });
        expect(entries).toHaveLength(2);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('read_file');
        expect(entries[1]?.record.args_digest).toMatch(/^[a-f0-9]{64}$/);
        expect(entries[1]?.record.started_at).toBe('2026-08-07T00:00:00.000Z');
    });

    test('tool_completed emits a parent message and linked tool call', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'tool_completed',
            session_id: 'sess-1',
            seq: 2,
            title: 'read_file',
            duration_ms: 1500,
        });
        expect(entries).toHaveLength(2);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('read_file');
        expect(entries[1]?.record.completed_at).toBe('2026-08-07T00:00:00.000Z');
        expect(entries[1]?.record.duration_ms).toBe(1500);
    });

    test('tool_call emits message + tool_call with started_at', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'tool_call',
            session_id: 'sess-1',
            seq: 3,
            title: 'Bash',
            rawInput: { cmd: 'ls' },
        });
        expect(entries).toHaveLength(2);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('Bash');
        expect(entries[1]?.record.started_at).toBe('2026-08-07T00:00:00.000Z');
        expect(entries[1]?.record.completed_at).toBeUndefined();
    });

    test('tool_call_update emits message + tool_call with completed_at', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'tool_call_update',
            session_id: 'sess-1',
            seq: 3,
            title: 'Bash',
            rawInput: { cmd: 'ls' },
        });
        expect(entries[1]?.record.completed_at).toBe('2026-08-07T00:00:00.000Z');
        expect(entries[1]?.record.started_at).toBeUndefined();
    });

    test('user record maps to user role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'user',
            session_id: 'sess-1',
            seq: 1,
            content: 'hello',
        });
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.disposition).toBe('keep');
        expect(entries[0]?.record.content_text).toBe('hello');
    });

    test('user_message record maps to user role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'user_message',
            session_id: 'sess-1',
            seq: 1,
            content: 'hello',
        });
        expect(entries[0]?.record.role).toBe('user');
    });

    test('user_message_chunk record maps to user role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'user_message_chunk',
            session_id: 'sess-1',
            seq: 1,
            content: 'hello',
        });
        expect(entries[0]?.record.role).toBe('user');
    });

    test('message record maps to user role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'message',
            session_id: 'sess-1',
            seq: 1,
            content: 'hello',
        });
        expect(entries[0]?.record.role).toBe('user');
    });

    test('assistant record maps to assistant role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'assistant',
            session_id: 'sess-1',
            seq: 1,
            content: 'response',
        });
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[0]?.record.disposition).toBe('keep');
    });

    test('agent_message_chunk record maps to assistant role', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'agent_message_chunk',
            session_id: 'sess-1',
            seq: 1,
            content: 'chunk',
        });
        expect(entries[0]?.record.role).toBe('assistant');
    });

    test('meta types (phase_changed, reasoning, system, etc.) map to meta disposition', () => {
        const metaTypes = [
            'phase_changed',
            'reasoning',
            'system',
            'turn_started',
            'turn_ended',
            'hook_execution',
            'plan',
            'session_recap',
            'loop_started',
            'mcp_server_starting',
        ];
        for (const metaType of metaTypes) {
            const entries = grokSplit({
                ts: '2026-08-07T00:00:00.000Z',
                type: metaType,
                session_id: 'sess-1',
                seq: 1,
            });
            expect(entries[0]?.record.role).toBe('meta');
            expect(entries[0]?.record.disposition).toBe('meta');
            expect(entries[0]?.record.record_type).toBe(metaType);
        }
    });

    test('unknown record (no type discriminator) is captured with stable field shape', () => {
        const entries = grokSplit({
            timestamp: 1784274007,
            foo: 'bar',
            baz: 1,
        });
        expect(entries[0]?.record.role).toBe('unknown');
        expect(entries[0]?.record.disposition).toBe('unknown');
        // stableFieldShape of { timestamp, foo, baz } → 'baz+foo+timestamp'
        expect(entries[0]?.record.record_type).toBe('baz+foo+timestamp');
    });

    test('determined but unlisted type maps to meta meta', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'some_new_event_type',
            session_id: 'sess-1',
            seq: 1,
        });
        expect(entries[0]?.record.role).toBe('meta');
        expect(entries[0]?.record.disposition).toBe('meta');
        expect(entries[0]?.record.record_type).toBe('some_new_event_type');
    });

    test('classifies observed eventType records as metadata', () => {
        const entries = grokSplit({
            eventType: 'file-change',
            parentSessionId: 'sess-1',
            timestamp: 1784274007,
        });
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.record_type).toBe('file-change');
        expect(entries[0]?.record.disposition).toBe('meta');
    });

    test('classifies observed prompt and snapshot records', () => {
        const prompt = grokSplit({
            is_bash: false,
            prompt: 'Explain this code',
            session_id: 'sess-1',
            timestamp: 1784274007,
        });
        expect(prompt[0]?.record.role).toBe('user');
        expect(prompt[0]?.record.content_text).toBe('Explain this code');

        const snapshot = grokSplit({
            after_snapshots: [],
            created_at: 1784274007,
            file_snapshots: [],
            prompt_index: 1,
        });
        expect(snapshot[0]?.record.record_type).toBe('file_snapshot');
        expect(snapshot[0]?.record.disposition).toBe('meta');
    });

    test('classifies observed question-answer records as assistant messages', () => {
        const entries = grokSplit({
            answer: 'Use the shared importer.',
            askedAt: 1784274007,
            btwSessionId: 'sess-1',
            question: 'How should this be imported?',
        });
        expect(entries[0]?.record.session_id).toBe('sess-1');
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[0]?.record.content_text).toBe('How should this be imported?\nUse the shared importer.');
    });

    test('normalizes unix second timestamps as numbers', () => {
        const entries = grokSplit({
            timestamp: 1784274007,
            type: 'user',
            session_id: 'sess-1',
            seq: 1,
            content: 'hi',
        });
        // 1784274007 seconds → 2026-07-07T???
        expect(entries[0]?.record.ts).toMatch(/^2026-/);
    });

    test('normalizes unix timestamps as numeric strings', () => {
        // Exercises normalizeTs string-numeric branch (lines 690-691)
        const entries = grokSplit({
            ts: '1784274007',
            type: 'user',
            session_id: 'sess-1',
            seq: 1,
            content: 'hi',
        });
        expect(entries[0]?.record.ts).toMatch(/^2026-/);
    });

    test('preserves non-numeric string timestamps as-is', () => {
        // Exercises normalizeTs non-numeric string branch (line 694)
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'user',
            session_id: 'sess-1',
            seq: 1,
            content: 'hi',
        });
        expect(entries[0]?.record.ts).toBe('2026-08-07T00:00:00.000Z');
    });

    test('normalizes grok updates.jsonl shape with sessionUpdate', () => {
        const entries = grokSplit({
            timestamp: 1784274045,
            method: 'session/update',
            params: {
                sessionId: 'sess-1',
                update: {
                    sessionUpdate: 'tool_call',
                    toolCallId: 'call-1',
                    title: 'read_file',
                    rawInput: { path: '/tmp/x' },
                    _meta: { 'x.ai/tool': { name: 'read_file' } },
                },
            },
        });
        expect(entries.some((e) => e.targetTable === 'history_tool_call')).toBe(true);
        expect(entries.every((e) => e.record.disposition !== 'unknown')).toBe(true);
        const tool = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(tool?.record.tool_name).toBe('read_file');
    });

    test('extracts content from object with text field', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'assistant',
            session_id: 'sess-1',
            seq: 1,
            content: { text: 'nested text' },
        });
        expect(entries[0]?.record.content_text).toBe('nested text');
    });

    test('extracts content from array of blocks', () => {
        const entries = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'assistant',
            session_id: 'sess-1',
            seq: 1,
            content: [{ text: 'part 1' }, { text: 'part 2' }],
        });
        expect(entries[0]?.record.content_text).toBe('part 1\npart 2');
    });
});

// ---------------------------------------------------------------------------
// E21 R1 — tool-call started_at from the issuing message timestamp
// ---------------------------------------------------------------------------

describe('tool-call started_at from the issuing message timestamp (E21 R1)', () => {
    const TS = '2026-08-07T00:00:00.000Z';
    const toolCall = (entries: readonly SplitEntry[]) =>
        entries.find((entry) => entry.targetTable === 'history_tool_call');

    test('claude: tool_use inherits the assistant message timestamp', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'assistant',
            timestamp: TS,
            content: [{ type: 'tool_use', id: 'toolu-e21', name: 'Bash', input: { command: 'ls' } }],
        });
        expect(toolCall(entries)?.record.started_at).toBe(TS);
        expect(toolCall(entries)?.record.started_at).toBe(entries[0]?.record.ts);
    });

    test('claude: a message with no timestamp leaves started_at undefined', () => {
        const entries = claudeSplit({
            sessionId: 'sess-1',
            type: 'assistant',
            content: [{ type: 'tool_use', id: 'toolu-e21', name: 'Bash', input: { command: 'ls' } }],
        });
        expect(toolCall(entries)?.record.started_at).toBeUndefined();
    });

    test('pi: toolCall inherits the assistant message timestamp', () => {
        const entries = piSplit({
            id: 'sess-1',
            type: 'assistant',
            timestamp: TS,
            content: [{ type: 'toolCall', id: 'tc-e21', name: 'Bash', input: { command: 'ls' } }],
        });
        expect(toolCall(entries)?.record.started_at).toBe(TS);
        expect(toolCall(entries)?.record.started_at).toBe(entries[0]?.record.ts);
    });

    test('omp: toolCall inherits the assistant message timestamp', () => {
        const entries = ompSplit({
            id: 'sess-1',
            type: 'assistant',
            ts: TS,
            content: [{ toolCall: { name: 'Bash', input: { command: 'ls' } } }],
        });
        expect(toolCall(entries)?.record.started_at).toBe(TS);
        expect(toolCall(entries)?.record.started_at).toBe(entries[0]?.record.ts);
    });

    test('codex: function_call inherits the message timestamp', () => {
        const entries = codexSplit({
            session_id: 'sess-1',
            type: 'assistant',
            timestamp: TS,
            payload: {
                content: 'running',
                response_item: { function_call: { name: 'Bash', arguments: { command: 'ls' } } },
            },
        });
        expect(toolCall(entries)?.record.started_at).toBe(TS);
        expect(toolCall(entries)?.record.started_at).toBe(entries[0]?.record.ts);
    });

    test('agy: tool_calls inherit the PLANNER_RESPONSE timestamp', () => {
        const entries = agySplit({
            type: 'PLANNER_RESPONSE',
            step_index: 3,
            created_at: TS,
            content: 'plan',
            tool_calls: [{ name: 'run', arguments: { command: 'ls' } }],
        });
        expect(toolCall(entries)?.record.started_at).toBe(TS);
        expect(toolCall(entries)?.record.started_at).toBe(entries[0]?.record.ts);
    });

    test('grok: tool_call_update keeps completed_at and no started_at', () => {
        const entries = grokSplit({
            ts: TS,
            type: 'tool_call_update',
            session_id: 'sess-1',
            seq: 3,
            title: 'Bash',
            rawInput: { cmd: 'ls' },
        });
        expect(entries[1]?.record.completed_at).toBe(TS);
        expect(entries[1]?.record.started_at).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// Field maps
// ---------------------------------------------------------------------------

describe('field maps', () => {
    const MESSAGE_KEYS = [
        'session_id',
        'seq',
        'turn_index',
        'role',
        'record_type',
        'disposition',
        'ts',
        'duration_ms',
        'model',
        'input_tokens',
        'output_tokens',
        'cache_read_tokens',
        'cache_write_tokens',
        'cost_usd',
        'content_text',
        'cwd',
        'provenance',
        'run_id',
        'task_wbs',
        'request_id',
    ];

    const TOOL_CALL_KEYS = [
        '_messageSplitIndex',
        'session_id',
        'seq',
        'tool_name',
        'call_id',
        'args_digest',
        'args_raw',
        'status',
        'started_at',
        'completed_at',
        'duration_ms',
        'result_bytes',
        'error_text',
        '_codexUsageCarrier',
    ];

    // 0678 R3: _codexUsageCarrier is an internal transport key the importer deletes before write.
    // 0736: history_skill_call columns join the same identity field maps so normalizeRecord keeps them.
    const SKILL_CALL_KEYS = [
        '_messageSplitIndex',
        'session_id',
        'seq',
        'skill_name',
        'invocation_kind',
        'skill_path',
        'args_raw',
        'args_digest',
        'call_id',
        'status',
        'started_at',
        'completed_at',
        'duration_ms',
    ];

    const ALL_KEYS = [
        ...new Set([
            ...MESSAGE_KEYS,
            ...TOOL_CALL_KEYS,
            ...SKILL_CALL_KEYS,
            '_codexUsageCarrier',
            // E93 1028 capability facts ride the identity field maps (marker key travels
            // into the record hash, then the DAO ignores it on insert).
            'capability_kind',
            'evidence_kind',
            'invocation_id',
            'origin_identity',
            '_capabilityConflict',
        ]),
    ];

    function checkFieldMap(_name: string, map: Record<string, string>) {
        expect(Object.keys(map).sort()).toEqual([...ALL_KEYS].sort());
        for (const key of ALL_KEYS) {
            expect(map[key]).toBe(key);
        }
    }

    test('CLAUDE_FIELD_MAP has all expected keys', () => {
        checkFieldMap('CLAUDE_FIELD_MAP', CLAUDE_FIELD_MAP);
    });

    test('PI_FIELD_MAP has all expected keys', () => {
        checkFieldMap('PI_FIELD_MAP', PI_FIELD_MAP);
    });

    test('OMP_FIELD_MAP has all expected keys', () => {
        checkFieldMap('OMP_FIELD_MAP', OMP_FIELD_MAP);
    });

    test('CODEX_FIELD_MAP has all expected keys', () => {
        checkFieldMap('CODEX_FIELD_MAP', CODEX_FIELD_MAP);
    });

    test('AGY_FIELD_MAP has all expected keys', () => {
        checkFieldMap('AGY_FIELD_MAP', AGY_FIELD_MAP);
    });

    test('GROK_FIELD_MAP has all expected keys', () => {
        checkFieldMap('GROK_FIELD_MAP', GROK_FIELD_MAP);
    });

    test('GEMINI_FIELD_MAP has all expected keys', () => {
        checkFieldMap('GEMINI_FIELD_MAP', GEMINI_FIELD_MAP);
    });
});

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

describe('zod schemas', () => {
    test('CLAUDE_SCHEMA passes through any object', () => {
        expect(CLAUDE_SCHEMA.parse({ a: 1 })).toEqual({ a: 1 });
        expect(CLAUDE_SCHEMA.parse({})).toEqual({});
    });

    test('PI_SCHEMA passes through any object', () => {
        expect(PI_SCHEMA.parse({ b: 2 })).toEqual({ b: 2 });
    });

    test('OMP_SCHEMA passes through any object', () => {
        expect(OMP_SCHEMA.parse({ c: 3 })).toEqual({ c: 3 });
    });

    test('CODEX_SCHEMA passes through any object', () => {
        expect(CODEX_SCHEMA.parse({ d: 4 })).toEqual({ d: 4 });
    });

    test('AGY_SCHEMA passes through any object', () => {
        expect(AGY_SCHEMA.parse({ e: 5 })).toEqual({ e: 5 });
    });

    test('GROK_SCHEMA passes through any object', () => {
        expect(GROK_SCHEMA.parse({ f: 6 })).toEqual({ f: 6 });
    });

    test('GEMINI_SCHEMA passes through any object', () => {
        expect(GEMINI_SCHEMA.parse({ g: 7 })).toEqual({ g: 7 });
    });
});

// ---------------------------------------------------------------------------
// maybeArgsRaw allowlist (task 0578 R3)
// ---------------------------------------------------------------------------

describe('maybeArgsRaw retention (task 0064)', () => {
    test('opencode todowrite/todoread retain args_raw; generic tools retain sanitized args', () => {
        expect(maybeArgsRaw('opencode', 'todowrite', { todos: [{ content: 'x' }] })).toContain('x');
        expect(maybeArgsRaw('opencode', 'todoread', {})).toBe('{}');
        expect(maybeArgsRaw('opencode', 'read', { file_path: 'src/index.ts' })).toBe('{"file_path":"src/index.ts"}');
    });

    test('bash tools retain the command string (pi/claude/opencode/omp, evidenced shapes)', () => {
        expect(maybeArgsRaw('pi', 'bash', { command: 'spur task show 0690 --json' })).toBe(
            'spur task show 0690 --json',
        );
        expect(maybeArgsRaw('claude', 'Bash', { command: 'ls -la', timeout: 5000 })).toBe('ls -la');
        expect(maybeArgsRaw('opencode', 'bash', { command: 'ls' })).toBe('ls');
        expect(maybeArgsRaw('omp', 'bash', { command: 'ls' })).toBe('ls');
    });

    test('bash retention degrades gracefully on non-command shapes and null', () => {
        expect(maybeArgsRaw('pi', 'bash', { timeout: 1000 })).toBe('{"timeout":1000}');
        expect(maybeArgsRaw('pi', 'bash', null)).toBeUndefined();
    });

    test('bash command arrays join with spaces and long commands truncate at the cap', () => {
        expect(maybeArgsRaw('pi', 'bash', { command: ['bash', '-lc', 'echo hi'] })).toBe('bash -lc echo hi');
        const long = 'x'.repeat(9000);
        expect(maybeArgsRaw('pi', 'bash', { command: long })).toHaveLength(8192);
    });

    test('pre-stringified shell args retain the command while SlashCommand stays structured JSON', () => {
        expect(maybeArgsRaw('codex', 'exec_command', JSON.stringify({ cmd: 'bun test' }))).toBe('bun test');
        expect(maybeArgsRaw('claude', 'SlashCommand', { command: '/sp-dev-verify', args: '0064' })).toBe(
            '{"command":"/sp-dev-verify","args":"0064"}',
        );
    });

    test('write tools prune bulky content payloads', () => {
        const largeCode = 'const a = 1;\n'.repeat(50);
        const result = maybeArgsRaw('claude', 'Edit', { file_path: 'src/a.ts', content: largeCode });
        expect(result).toBeDefined();
        expect(result).toContain('src/a.ts');
        expect(result).toContain('[omitted');
    });

    test('skill tools retain skill and argument payload', () => {
        const result = maybeArgsRaw('claude', 'Skill', { skill: 'sp:dev-plan', args: '--feature 123' });
        expect(result).toBe('{"skill":"sp:dev-plan","args":"--feature 123"}');
    });

    test('sanitizes recursively through objects nested in arrays (AC2)', () => {
        const payload = {
            edits: [
                {
                    target_file: 'src/a.ts',
                    line_range: { start: 1, end: 10 },
                    content: 'x'.repeat(51_200),
                },
            ],
        };
        const result = maybeArgsRaw('claude', 'replace_file_content', payload) ?? '';
        expect(result.length).toBeLessThanOrEqual(8192);
        const parsed: unknown = JSON.parse(result); // valid JSON, never sliced
        expect(parsed).toEqual({
            edits: [
                {
                    target_file: 'src/a.ts',
                    line_range: { start: 1, end: 10 },
                    content: '[omitted 51200 chars]',
                },
            ],
        });
    });

    test('parses, prunes, and re-serializes pre-stringified Codex arguments (AC3)', () => {
        const args = JSON.stringify({
            skill: 'sp:dev-fix',
            skill_args: '--task 0064',
            replacement_content: 'y'.repeat(20_000),
        });
        const result = maybeArgsRaw('codex', 'apply_patch', args) ?? '';
        const parsed = JSON.parse(result) as Record<string, unknown>;
        expect(parsed.skill).toBe('sp:dev-fix');
        expect(parsed.skill_args).toBe('--task 0064');
        expect(parsed.replacement_content).toBe('[omitted 20000 chars]');
    });

    test('oversized sanitized output collapses into a valid JSON truncation wrapper (AC4)', () => {
        const payload: Record<string, string> = {};
        for (let i = 0; i < 200; i += 1) payload[`note_${i}`] = 'detail '.repeat(30);
        const result = maybeArgsRaw('claude', 'notes', payload) ?? '';
        expect(result.length).toBeLessThanOrEqual(8192);
        const wrapper = JSON.parse(result) as { _truncated: boolean; omittedChars: number; preview: string };
        expect(wrapper._truncated).toBe(true);
        expect(wrapper.omittedChars).toBeGreaterThan(0);
        expect(wrapper.preview).toContain('note_0');
        // Round-trip equality proves the text was produced by JSON.stringify, not sliced.
        expect(result).toBe(JSON.stringify(JSON.parse(result)));
    });

    test('truncates ordinary long strings with an explicit original-length marker', () => {
        const result = maybeArgsRaw('claude', 'grep', { pattern: 'z'.repeat(2_000), path: 'src' }) ?? '';
        const parsed = JSON.parse(result) as { pattern: string; path: string };
        expect(parsed.path).toBe('src');
        expect(parsed.pattern).toBe(`${'z'.repeat(1000)}[truncated 2000 chars]`);
    });

    test('JSON primitives retain as valid JSON scalars (R3)', () => {
        expect(maybeArgsRaw('codex', 'count', 42)).toBe('42');
        expect(maybeArgsRaw('codex', 'flag', true)).toBe('true');
        expect(maybeArgsRaw('codex', 'empty', [])).toBe('[]');
    });
});

// ---------------------------------------------------------------------------
// Typed producer args_raw parity (task 0064 AC1)
// ---------------------------------------------------------------------------

describe('typed producer args_raw parity (task 0064 AC1)', () => {
    function toolEntries(entries: readonly SplitEntry[]) {
        return entries.filter((entry) => entry.targetTable === 'history_tool_call');
    }

    test('claude tool_use retains sanitized args', () => {
        const entries = claudeSplit({
            sessionId: 'sess-64',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/a.ts', old: 'x', new: 'y' } }],
        });
        const [tool] = toolEntries(entries);
        expect(JSON.parse(String(tool?.record.args_raw))).toEqual({ file_path: 'src/a.ts', old: 'x', new: 'y' });
    });

    test('pi toolCall retains args for non-allowlisted tools', () => {
        const entries = piSplit({
            id: 'sess-64',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            content: [{ toolCall: { name: 'read', arguments: { path: 'src/index.ts' } } }],
        });
        const [tool] = toolEntries(entries);
        expect(tool?.record.args_raw).toBe('{"path":"src/index.ts"}');
    });

    test('codex function_call retains command string for shell tools', () => {
        const entries = codexSplit({
            session_id: 'sess-64',
            type: 'assistant',
            timestamp: '2026-08-07T00:00:00.000Z',
            payload: {
                content: 'running',
                response_item: { function_call: { name: 'Bash', arguments: { command: 'bun test' } } },
            },
        });
        const [tool] = toolEntries(entries);
        expect(tool?.record.args_raw).toBe('bun test');
    });

    test('agy tool_calls retain args', () => {
        const entries = agySplit({
            type: 'PLANNER_RESPONSE',
            step_index: 1,
            created_at: '2026-08-07T00:00:00.000Z',
            content: 'inspecting',
            tool_calls: [{ name: 'view_file', input: { AbsolutePath: '/tmp/test.ts' } }],
        });
        const [tool] = toolEntries(entries);
        expect(tool?.record.args_raw).toBe('{"AbsolutePath":"/tmp/test.ts"}');
    });

    test('gemini toolCalls retain args', () => {
        const entries = geminiSplit(
            {
                id: 'message-64',
                type: 'gemini',
                timestamp: '2026-08-07T00:00:00.000Z',
                content: 'reading',
                toolCalls: [{ name: 'read_file', args: { path: '/tmp/a' }, result: 'ok' }],
            },
            { source: 'gemini', sourceFile: '/gemini/tmp/chats/session-64.jsonl', sourceLine: 1, splitIndex: 0 },
        );
        const [tool] = toolEntries(entries);
        expect(tool?.record.args_raw).toBe('{"path":"/tmp/a"}');
    });

    test('grok invocation rows retain args; completion-only rows stay undefined', () => {
        const started = grokSplit({
            ts: '2026-08-07T00:00:00.000Z',
            type: 'tool_started',
            session_id: 'sess-64',
            seq: 1,
            title: 'read_file',
            rawInput: { path: '/tmp/x' },
        });
        const startedTool = toolEntries(started);
        expect(startedTool[0]?.record.args_raw).toBe('{"path":"/tmp/x"}');

        const completed = grokSplit({
            ts: '2026-08-07T00:00:01.000Z',
            type: 'tool_completed',
            session_id: 'sess-64',
            seq: 1,
            title: 'read_file',
            duration_ms: 50,
        });
        const completedTool = toolEntries(completed);
        expect(completedTool[0]?.record.args_raw).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// Mapper fidelity fixtures (task 0580) — real session-record shapes
// ---------------------------------------------------------------------------

describe('mapper fidelity fixtures (task 0580)', () => {
    test('codex rollout: response_item message uses payload.role, not transport type (D1)', () => {
        const entries = codexSplit({
            timestamp: '2026-08-17T00:00:00.000Z',
            type: 'response_item',
            payload: {
                type: 'message',
                role: 'developer',
                content: [{ type: 'input_text', text: '<skills_instructions>hi</skills_instructions>' }],
            },
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]?.record.role).toBe('user');
        expect(entries[0]?.record.record_type).toBe('response_item');
        expect(entries[0]?.record.content_text).toContain('skills_instructions');
    });

    test('codex rollout: reasoning item maps to assistant with summary content (D1)', () => {
        const entries = codexSplit({
            timestamp: '2026-08-17T00:00:00.000Z',
            type: 'response_item',
            payload: { type: 'reasoning', summary: [{ type: 'summary_text', text: 'thinking…' }] },
        });
        expect(entries[0]?.record.role).toBe('assistant');
        expect(entries[0]?.record.content_text).toBe('thinking…');
    });

    test('codex rollout: custom_tool_call payload is the item; emits tool row (D1)', () => {
        const entries = codexSplit({
            timestamp: '2026-08-17T00:00:00.000Z',
            type: 'response_item',
            payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: 'c1', input: '*** Begin Patch' },
        });
        expect(entries[0]?.record.role).toBe('tool');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.tool_name).toBe('apply_patch');
        expect(entries[1]?.record.call_id).toBe('c1');
    });

    test('codex rollout: token_count event_msg yields usage from payload.info.last_token_usage (R2)', () => {
        const entries = codexSplit({
            timestamp: '2026-08-17T00:00:00.000Z',
            type: 'event_msg',
            payload: {
                type: 'token_count',
                info: { last_token_usage: { input_tokens: 7, cached_input_tokens: 3, output_tokens: 5 } },
            },
        });
        expect(entries[0]?.record.role).toBe('meta');
        // 0678 R3: usage no longer lands on the meta row (it never counted toward step-level
        // support there); it rides _codexUsageCarrier for importer-side attribution to the
        // preceding assistant message.
        expect(entries[0]?.record.input_tokens ?? null).toBeNull();
        expect(((entries[0]?.record ?? {}) as Record<string, unknown>)._codexUsageCarrier).toEqual({
            input: 7,
            output: 5,
            cacheRead: 3,
        });
    });

    test('claude: usage read from message.usage when top-level usage absent (D2)', () => {
        const entries = claudeSplit({
            type: 'assistant',
            timestamp: '2026-08-17T00:00:00.000Z',
            sessionId: 's1',
            message: { role: 'assistant', usage: { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 4 } },
        });
        expect(entries[0]?.record.input_tokens).toBe(11);
        expect(entries[0]?.record.output_tokens).toBe(22);
        expect(entries[0]?.record.cache_read_tokens).toBe(4);
    });

    test('grok: toolMeta.name wins over title; title fallback strips backticks (D3)', () => {
        const withMeta = grokSplit({
            ts: '2026-08-17T00:00:00.000Z',
            type: 'tool_started',
            session_id: 'g1',
            seq: 1,
            title: 'Read `/long/path`',
            _meta: { 'x.ai/tool': { name: 'fs_read', kind: 'fs_read' } },
        });
        expect(withMeta[1]?.record.tool_name).toBe('fs_read');

        const titleOnly = grokSplit({
            ts: '2026-08-17T00:00:00.000Z',
            type: 'tool_started',
            session_id: 'g1',
            seq: 1,
            title: 'Read `/long/path`',
        });
        expect(titleOnly[1]?.record.tool_name).toBe('Read');
    });

    test('grok: absent ts persists undefined, not epoch-0 sentinel (D4/R5)', () => {
        const entries = grokSplit({ type: 'tool_started', session_id: 'g1', seq: 1 });
        expect(entries[0]?.record.ts).toBeUndefined();
    });

    test('codex: absent timestamp persists undefined, not epoch-0 sentinel (D4/R5)', () => {
        const entries = codexSplit({ type: 'event_msg', payload: { type: 'task_started' } });
        expect(entries[0]?.record.ts).toBeUndefined();
    });

    test('pi: numeric epoch ts (s and ms) normalized to ISO (R6)', () => {
        const sec = piSplit({ ts: 1755388800, text: 'hi' });
        expect(sec[0]?.record.ts).toBe('2025-08-17T00:00:00.000Z');
        const ms = piSplit({ ts: 1755388800000, text: 'hi' });
        expect(ms[0]?.record.ts).toBe('2025-08-17T00:00:00.000Z');
    });
});

// ---------------------------------------------------------------------------
// Claude request_id / call_id / tool_result signals (task 0624 R2)
// ---------------------------------------------------------------------------

describe('claudeSplit 0624 R2 fields', () => {
    test('assistant message carries requestId as request_id; tool_use id becomes call_id', () => {
        const entries = claudeSplit({
            sessionId: 'sess-r2',
            type: 'assistant',
            requestId: 'req_abc123',
            timestamp: '2026-08-20T00:00:00.000Z',
            message: {
                id: 'msg_1',
                model: 'claude-5',
                content: [{ type: 'tool_use', id: 'toolu_01', name: 'Bash', input: { command: 'ls' } }],
            },
        });
        const message = entries.find((e) => e.targetTable === 'history_message');
        const tool = entries.find((e) => e.targetTable === 'history_tool_call');
        expect(message?.record.request_id).toBe('req_abc123');
        expect(tool?.record.call_id).toBe('toolu_01');
    });

    test('request_id is null when the line has no requestId', () => {
        const entries = claudeSplit({
            sessionId: 's',
            type: 'user',
            timestamp: '2026-08-20T00:00:00.000Z',
            content: 'hi',
        });
        expect(entries[0]?.record.request_id).toBeNull();
    });
});

describe('claudeToolResultTiming (0624 R2)', () => {
    test('parses a tool_result block: id, epoch timestamp, serialized byte size', () => {
        const payload = { stdout: 'x'.repeat(41) }; // JSON.stringify length = 55
        const t = claudeToolResultTiming({
            type: 'user',
            timestamp: '2026-08-20T01:02:03.000Z',
            message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_9', content: payload }] },
            toolUseResult: { durationMs: 1_234 },
        });
        expect(t).not.toBeNull();
        expect(t?.toolCallId).toBe('toolu_9');
        expect(t?.timestampMs).toBe(Date.parse('2026-08-20T01:02:03.000Z'));
        expect(t?.durationMs).toBe(1_234);
        expect(t?.resultBytes).toBe(JSON.stringify(payload).length);
        expect(Number.isFinite(t?.resultBytes ?? NaN)).toBe(true);
    });

    test('falls back to toolUseResult when block content is absent', () => {
        const raw = { stdout: 'ok' };
        const t = claudeToolResultTiming({
            type: 'user',
            message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] },
            toolUseResult: { ...raw, durationSeconds: 1.25 },
        });
        expect(t?.resultBytes).toBe(JSON.stringify({ ...raw, durationSeconds: 1.25 }).length);
        expect(t?.durationMs).toBe(1_250);
    });

    test('returns null for non-tool_result lines and missing tool_use_id', () => {
        expect(claudeToolResultTiming({ type: 'user', message: { content: 'plain' } })).toBeNull();
        expect(claudeToolResultTiming({ message: { content: [{ type: 'text', text: 'x' }] } })).toBeNull();
        expect(claudeToolResultTiming({ message: { content: [{ type: 'tool_result' }] } })).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// Canonical session identity extraction (task 0638 R4)
// ---------------------------------------------------------------------------

describe('sessionIdFromSourcePath (0638 R4)', () => {
    test('extracts AGY session id from POSIX and Windows brain paths', () => {
        const posix =
            '/home/r/.gemini/antigravity-cli/brain/11111111-1111-4111-8111-111111111111/.system_generated/logs/transcript.jsonl';
        const win =
            'C:\\Users\\r\\.gemini\\antigravity-cli\\brain\\11111111-1111-4111-8111-111111111111\\.system_generated\\logs\\transcript.jsonl';
        expect(sessionIdFromSourcePath('agy', posix)).toBe('11111111-1111-4111-8111-111111111111');
        expect(sessionIdFromSourcePath('antigravity', win)).toBe('11111111-1111-4111-8111-111111111111');
    });

    test('extracts Codex session id from POSIX and Windows rollout filenames', () => {
        const posix =
            '/Users/r/.codex/sessions/2026/08/23/rollout-2026-08-23T12-00-00-22222222-2222-4222-8222-222222222222.jsonl';
        const win =
            'C:\\Users\\r\\.codex\\sessions\\2026\\08\\23\\rollout-2026-08-23T12-00-00-22222222-2222-4222-8222-222222222222.jsonl';
        expect(sessionIdFromSourcePath('codex', posix)).toBe('22222222-2222-4222-8222-222222222222');
        expect(sessionIdFromSourcePath('codex', win)).toBe('22222222-2222-4222-8222-222222222222');
    });

    test('returns undefined for non-UUID or malformed paths', () => {
        expect(sessionIdFromSourcePath('agy', '/home/r/brain/not-a-uuid/transcript.jsonl')).toBeUndefined();
        expect(sessionIdFromSourcePath('codex', '/home/r/rollout-not-a-uuid.jsonl')).toBeUndefined();
        expect(sessionIdFromSourcePath('codex', '/home/r/session-123.jsonl')).toBeUndefined();
        expect(
            sessionIdFromSourcePath('claude', '/home/r/brain/11111111-1111-4111-8111-111111111111/transcript.jsonl'),
        ).toBeUndefined();
    });
});

describe('codexSplit & agySplit session identity resolution (0638 R4)', () => {
    test('codex: explicit session_id wins over context source path', () => {
        const context = {
            source: 'codex',
            sourceFile: '/sessions/rollout-2026-08-23T12-00-00-22222222-2222-4222-8222-222222222222.jsonl',
            sourceLine: 1,
            splitIndex: 0,
        };
        const entries = codexSplit(
            {
                session_id: 'explicit-codex-sess',
                type: 'response_item',
                payload: { type: 'message', role: 'user', content: 'hello' },
            },
            context,
        );
        expect(entries[0]?.record.session_id).toBe('explicit-codex-sess');
    });

    test('codex: session_meta payload.id wins for session_meta envelope', () => {
        const entries = codexSplit({
            type: 'session_meta',
            payload: { id: 'meta-session-uuid', title: 'test session' },
        });
        expect(entries[0]?.record.session_id).toBe('meta-session-uuid');
    });

    test('codex: non-session_meta payload.id does NOT become session_id; path extraction applies', () => {
        const context = {
            source: 'codex',
            sourceFile: '/sessions/rollout-2026-08-23T12-00-00-22222222-2222-4222-8222-222222222222.jsonl',
            sourceLine: 1,
            splitIndex: 0,
        };
        const entries = codexSplit(
            {
                type: 'response_item',
                payload: { id: 'item-uuid-should-not-be-sess', type: 'message', role: 'assistant', content: 'hi' },
            },
            context,
        );
        expect(entries[0]?.record.session_id).toBe('22222222-2222-4222-8222-222222222222');
    });

    test('codex: legacy short format retains raw.id as session_id', () => {
        const entries = codexSplit({
            id: 'legacy-short-sess',
            timestamp: '2026-08-23T00:00:00.000Z',
            instructions: 'legacy instructions',
        });
        expect(entries[0]?.record.session_id).toBe('legacy-short-sess');
    });

    test('agy: path extraction assigns canonical session_id to messages and tool calls', () => {
        const context = {
            source: 'agy',
            sourceFile:
                '/home/r/.gemini/antigravity-cli/brain/11111111-1111-4111-8111-111111111111/.system_generated/logs/transcript.jsonl',
            sourceLine: 5,
            splitIndex: 0,
        };
        const entries = agySplit(
            {
                type: 'PLANNER_RESPONSE',
                created_at: '2026-08-23T12:00:00.000Z',
                content: 'planning to run command',
                tool_calls: [{ name: 'run_command', input: { cmd: 'ls' } }],
            },
            context,
        );
        expect(entries).toHaveLength(2);
        expect(entries[0]?.targetTable).toBe('history_message');
        expect(entries[0]?.record.session_id).toBe('11111111-1111-4111-8111-111111111111');
        expect(entries[1]?.targetTable).toBe('history_tool_call');
        expect(entries[1]?.record.session_id).toBe('11111111-1111-4111-8111-111111111111');
    });

    test('agy: explicit session_id / conversation_id wins over context path', () => {
        const context = {
            source: 'agy',
            sourceFile:
                '/home/r/.gemini/antigravity-cli/brain/11111111-1111-4111-8111-111111111111/.system_generated/logs/transcript.jsonl',
            sourceLine: 1,
            splitIndex: 0,
        };
        const entries = agySplit(
            {
                conversation_id: 'conv-explicit-uuid',
                type: 'USER_INPUT',
                content: 'hello',
            },
            context,
        );
        expect(entries[0]?.record.session_id).toBe('conv-explicit-uuid');
    });
});

describe('1131 R1 — argsDigest fidelity', () => {
    test('two long bash commands differing in one path segment produce different digests', () => {
        // Both commands exceed the old 80-char collapse; only the path segment differs.
        const a = {
            command: `bash /opt/workspace/alpha/checkout-long-tree/scripts/build-all.sh --target full --verbose`,
        };
        const b = {
            command: `bash /opt/workspace/beta/checkout-long-tree/scripts/build-all.sh --target full --verbose`,
        };
        expect(a.command.length).toBeGreaterThan(80);
        expect(argsDigest(a)).not.toBe(argsDigest(b));
    });
});

describe('session id of pi subagent files', () => {
    const idOf = (sourceFile: string): unknown =>
        piSplit({ type: 'user', content: 'hi' }, { sourceFile, sourceLine: 1 } as never)[0]?.record.session_id;

    test('runs stored as session.jsonl get distinct ids from their run folder', () => {
        const parent = '/h/.pi/agent/sessions/--proj--/2026-12-25T22-34-08-232Z_01a2af57';
        expect(idOf(`${parent}/6191e2a0/run-0/session.jsonl`)).toBe('6191e2a0-run-0');
        expect(idOf(`${parent}/6191e2a0/run-1/session.jsonl`)).toBe('6191e2a0-run-1');
        expect(idOf(`${parent}/7b189566/run-0/session.jsonl`)).toBe('7b189566-run-0');
    });

    test('every other file keeps its name as id', () => {
        expect(idOf('/h/.pi/agent/sessions/--proj--/2026-12-25_01a2af57.jsonl')).toBe('2026-12-25_01a2af57');
        expect(idOf('/h/elsewhere/session.jsonl')).toBe('session');
    });

    test('a reply copied into two files keeps the provider response id, so readers can count it once', () => {
        const reply = { type: 'message', message: { role: 'assistant', responseId: 'resp_1', content: [] } };
        const requestId = (raw: Record<string, unknown>, sourceFile: string): unknown =>
            piSplit(raw, { sourceFile, sourceLine: 1 } as never)[0]?.record.request_id;
        expect(requestId(reply, '/h/p/6191e2a0/run-0/session.jsonl')).toBe('resp_1');
        expect(requestId(reply, '/h/p/subagent-artifacts/6191e2a0_worker_transcript.jsonl')).toBe('resp_1');
        expect(requestId({ type: 'user', content: 'hi' }, '/h/p/a.jsonl')).toBeNull();
    });
});
