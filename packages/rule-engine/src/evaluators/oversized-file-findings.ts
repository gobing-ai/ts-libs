/**
 * Shared finding builder for files {@link scanFiles} skipped for exceeding
 * {@link MAX_SCANNED_FILE_BYTES}. Every content evaluator reports them so a rule
 * cannot pass over bytes it never read (task 0060 R15 / task 1694).
 */

import {
    type ConstraintFinding,
    type ConstraintRule,
    createFinding,
    type FindingKind,
    type RuleSeverity,
} from '../types';
import { MAX_SCANNED_FILE_BYTES, type SkippedFile } from './file-discovery';

/** Severity and kind overrides for {@link oversizedFileFindings}. */
export interface OversizedFileFindingOptions {
    /** Finding severity: rule severity for `secrets-scanner`, `info` for the other evaluators. */
    severity: RuleSeverity;
    /** Set `error` for a rule that claims absence (secrets scan); omitted for the rest. */
    kind?: FindingKind;
}

/**
 * Build one `scan:oversized` finding per skipped file: file path set, no line, and
 * a message naming the file size and the cap. `createFinding` inherits rule severity
 * and cannot override it, so the caller's severity is applied on the result.
 */
export function oversizedFileFindings(
    rule: ConstraintRule,
    skipped: readonly SkippedFile[],
    options: OversizedFileFindingOptions,
): ConstraintFinding[] {
    return skipped.map(({ file, size }) => {
        const finding = createFinding(
            rule,
            `File not scanned: ${size} bytes exceeds the ${MAX_SCANNED_FILE_BYTES}-byte scan cap`,
            file,
            {
                code: 'scan:oversized',
                ...(options.kind !== undefined ? { kind: options.kind } : {}),
            },
        );
        return { ...finding, severity: options.severity };
    });
}
