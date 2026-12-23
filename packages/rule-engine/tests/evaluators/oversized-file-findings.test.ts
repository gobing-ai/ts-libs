import { describe, expect, test } from 'bun:test';
import { MAX_SCANNED_FILE_BYTES } from '../../src/evaluators/file-discovery';
import { oversizedFileFindings } from '../../src/evaluators/oversized-file-findings';
import type { ConstraintRule } from '../../src/types';

function makeRule(severity: ConstraintRule['severity'] = 'error'): ConstraintRule {
    return {
        id: 'test-rule',
        description: 'test',
        enabled: true,
        severity,
        evaluator: { type: 'regex' },
    };
}

describe('oversizedFileFindings', () => {
    test('returns no findings when nothing was skipped', () => {
        expect(oversizedFileFindings(makeRule(), [], { severity: 'info' })).toEqual([]);
    });

    test('builds a scan:oversized finding with path, size and cap, and no line', () => {
        const findings = oversizedFileFindings(makeRule('error'), [{ file: 'dist/bundle.js', size: 3_150_000 }], {
            severity: 'info',
        });
        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            ruleId: 'test-rule',
            severity: 'info',
            filePath: 'dist/bundle.js',
            code: 'scan:oversized',
        });
        expect(findings[0]?.kind).toBeUndefined();
        expect(findings[0]?.line).toBeUndefined();
        expect(findings[0]?.message).toContain('3150000');
        expect(findings[0]?.message).toContain(String(MAX_SCANNED_FILE_BYTES));
    });

    test('applies the requested severity and error kind', () => {
        const findings = oversizedFileFindings(makeRule('warning'), [{ file: 'huge.txt', size: 2_000_001 }], {
            severity: 'warning',
            kind: 'error',
        });
        expect(findings[0]).toMatchObject({ severity: 'warning', kind: 'error', filePath: 'huge.txt' });
    });
});
