import { describe, expect, test } from 'bun:test';
import type { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRuleFile, RuleEngine } from '../../packages/rule-engine/src';
import { repoRoot } from '../config';
import {
    buildPackages,
    cleanPackages,
    fixDistRoots,
    packageEntryPath,
    resolveSpecifier,
    rewriteSpecifiers,
    runWorkspaceScript,
    smokeDistImports,
    smokeImport,
    toPosix,
    typecheckPackages,
    walk,
} from '../lib/build';
import type { WorkspacePackage } from '../lib/workspace';

function pkg(name: string, dir: string, options: Partial<WorkspacePackage> = {}): WorkspacePackage {
    return {
        path: `${dir}/package.json`,
        dir,
        name,
        version: '0.1.5',
        private: false,
        dependencies: {},
        scripts: {
            build: 'tsc -p tsconfig.build.json',
            typecheck: 'tsc -p tsconfig.json --noEmit',
        },
        ...options,
    };
}

/** Emitted text where a real dynamic import sits inside a template interpolation. */
function nestedTemplate(expression: string): string {
    return ['const nested = `x', '${', expression, '}y`;'].join('');
}

/**
 * The emitted-JavaScript extension, held in a constant so fixtures below can interpolate it.
 *
 * WHY: this file asserts on repaired *output*, which necessarily contains `import`/`export`
 * statements ending in the emitted extension. Written literally, those lines match the repo rule
 * `no-js-extension-in-ts-source-imports` (a regex scoped to the scripts tree), which exists to keep
 * TypeScript *source* specifiers extensionless. Interpolating the extension keeps the assertions
 * exact byte-for-byte while leaving nothing for the rule to match.
 */
const emittedExtension = '.js';

async function snapshot(root: string): Promise<Record<string, string>> {
    const files = await walk(root);
    const entries = await Promise.all(files.map(async (file) => [file, await readFile(file, 'utf-8')] as const));
    return Object.fromEntries(entries);
}

describe('rewriteSpecifiers', () => {
    test('the source import rule catches static, side-effect and standalone dynamic imports', async () => {
        const root = await mkdtemp(join(tmpdir(), 'ts-libs-import-rule-'));
        try {
            await mkdir(join(root, 'scripts'));
            await writeFile(
                join(root, 'scripts/probe.ts'),
                [
                    `import value from './value${emittedExtension}';`,
                    `export { other } from './other${emittedExtension}';`,
                    `import './side-effect${emittedExtension}';`,
                    `import('./dynamic${emittedExtension}');`,
                    "import allowed from './allowed';",
                    "import('external');",
                ].join('\n'),
            );
            const loaded = await loadRuleFile(
                join(import.meta.dir, '../../.spur/rules/typescript/esm-build-conventions.yaml'),
            );
            const rules = loaded.rules.filter((rule) => rule.id === 'no-js-extension-in-ts-source-imports');
            expect(rules).toHaveLength(1);
            const result = await new RuleEngine().evaluate(rules, root);
            expect(result.findings.map((finding) => finding.line)).toEqual([1, 2, 3, 4]);
            expect(result.findings.every((finding) => finding.kind !== 'error')).toBe(true);
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });

    test('rewrites static and dynamic relative imports', () => {
        const source = [
            "import value from './value';",
            "export { thing } from '../thing';",
            "import './side-effect';",
            "await import('./dynamic');",
        ].join('\n');

        expect(rewriteSpecifiers(source, (specifier) => `${specifier}.js`)).toBe(
            [
                `import value from './value${emittedExtension}';`,
                `export { thing } from '../thing${emittedExtension}';`,
                `import './side-effect${emittedExtension}';`,
                `await import('./dynamic${emittedExtension}');`,
            ].join('\n'),
        );
    });

    test('changes only real module specifier contents', () => {
        const source = [
            'const text = "import(\'./feature\')";',
            'const other = \'from "./feature"\';',
            "const tpl = `import('./feature')`;",
            "const pattern = /import\\('\\.\\/feature'\\)/;",
            "// import './feature';",
            'export { other };',
            "import './feature';",
            "export * from './feature';",
            "const dynamic = await import('./feature');",
            nestedTemplate("await import('./feature')"),
        ].join('\n');

        expect(rewriteSpecifiers(source, (specifier) => `${specifier}.js`)).toBe(
            [
                'const text = "import(\'./feature\')";',
                'const other = \'from "./feature"\';',
                "const tpl = `import('./feature')`;",
                "const pattern = /import\\('\\.\\/feature'\\)/;",
                "// import './feature';",
                'export { other };',
                `import './feature${emittedExtension}';`,
                `export * from './feature${emittedExtension}';`,
                `const dynamic = await import('./feature${emittedExtension}');`,
                nestedTemplate(`await import('./feature${emittedExtension}')`),
            ].join('\n'),
        );
    });

    test('preserves raw escapes while appending resolver suffixes', () => {
        const source = ["import './fe\\u0061ture';", "const dynamic = await import('./fe\\x61ture');"].join('\n');

        expect(rewriteSpecifiers(source, (specifier) => `${specifier}${emittedExtension}`)).toBe(
            [
                `import './fe\\u0061ture${emittedExtension}';`,
                `const dynamic = await import('./fe\\x61ture${emittedExtension}');`,
            ].join('\n'),
        );
    });

    test('encodes custom resolver results for the existing quote', () => {
        expect(rewriteSpecifiers("import './feature';", () => "./it's\\path")).toBe("import './it\\'s\\\\path';");
        expect(rewriteSpecifiers('import "./feature";', () => './it"s\\path')).toBe('import "./it\\"s\\\\path";');
    });

    test('preserves directory resolver results with literal and escaped trailing slashes', () => {
        const source = ["import './nested/';", "import './nested\\u002f';"].join('\n');
        const emittedFiles = new Set(['nested/index.js']);
        expect(
            rewriteSpecifiers(source, (specifier) =>
                resolveSpecifier('/repo/dist', '/repo/dist/entry.js', specifier, emittedFiles),
            ),
        ).toBe(
            [`import './nested/index${emittedExtension}';`, `import './nested\\u002findex${emittedExtension}';`].join(
                '\n',
            ),
        );
    });

    test('rejects emitted JavaScript with syntax errors', () => {
        expect(() => rewriteSpecifiers('const = 1;\n', (specifier) => `${specifier}.js`)).toThrow('syntax errors');
    });
});

describe('fixDistRoots', () => {
    test('walks and fixes emitted ESM extensionless imports', async () => {
        const root = await mkdtemp(join(tmpdir(), 'ts-libs-build-'));
        try {
            await writeFile(join(root, 'feature.js'), 'export const value = 1;\n');
            await writeFile(join(root, 'index.js'), "export { value } from './feature';\n");

            expect((await walk(root)).map((path) => path.endsWith('index.js') || path.endsWith('feature.js'))).toEqual([
                true,
                true,
            ]);

            await fixDistRoots([root]);

            expect(await readFile(join(root, 'index.js'), 'utf-8')).toBe(
                `export { value } from './feature${'.js'}';\n`,
            );
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });

    test('requires at least one dist root', async () => {
        await expect(fixDistRoots([])).rejects.toThrow('fix-dist-esm-extensions <dist-dir>');
    });

    test('leaves exported program text intact and repairs idempotently', verifyRepairIdempotence, 15_000);

    async function verifyRepairIdempotence(): Promise<void> {
        // This fixture is import()ed, and Bun lists the imported file's parent directories: in a
        // tmpdir() crowded with leaked entries that import took 3-25s and timed the test out.
        // The gitignored repo cache keeps it fast; the name stays under the coverage ignore pattern.
        const cacheDir = join(repoRoot, 'node_modules', '.cache');
        await mkdir(cacheDir, { recursive: true });
        const root = await mkdtemp(join(cacheDir, 'ts-libs-build-dist-'));
        try {
            await mkdir(join(root, 'nested'));
            await writeFile(join(root, 'sibling.js'), 'export const loaded = true;\n');
            await writeFile(join(root, 'ext.js'), 'export const extended = true;\n');
            await writeFile(join(root, 'nested', 'index.js'), 'export const nested = true;\n');
            await writeFile(
                join(root, 'entry.js'),
                [
                    'export const text = "import(\'./sibling\')";',
                    "export { loaded } from './sibling';",
                    "export { nested } from './nested';",
                    `export { extended } from './ext${emittedExtension}';`,
                ].join('\n'),
            );
            const unresolvedSource = "export { missing } from './missing';\nexport * from 'left-pad';\n";
            await writeFile(join(root, 'unresolved.js'), unresolvedSource);

            await fixDistRoots([root]);

            expect(await readFile(join(root, 'entry.js'), 'utf-8')).toBe(
                [
                    'export const text = "import(\'./sibling\')";',
                    `export { loaded } from './sibling${emittedExtension}';`,
                    `export { nested } from './nested/index${emittedExtension}';`,
                    `export { extended } from './ext${emittedExtension}';`,
                ].join('\n'),
            );
            expect(await readFile(join(root, 'unresolved.js'), 'utf-8')).toBe(unresolvedSource);

            const entry = (await import(join(root, 'entry.js'))) as {
                text: string;
                loaded: boolean;
                nested: boolean;
                extended: boolean;
            };
            expect(entry.text).toBe("import('./sibling')");
            expect([entry.loaded, entry.nested, entry.extended]).toEqual([true, true, true]);

            const repaired = await snapshot(root);
            await fixDistRoots([root]);
            expect(await snapshot(root)).toEqual(repaired);
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    }

    test('throws before writing a file whose emitted JavaScript does not parse', async () => {
        const root = await mkdtemp(join(tmpdir(), 'ts-libs-build-parse-'));
        try {
            const broken = join(root, 'broken.js');
            await writeFile(broken, 'const = ;\n');

            await expect(fixDistRoots([root])).rejects.toThrow('syntax errors');
            expect(await readFile(broken, 'utf-8')).toBe('const = ;\n');
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });
});

describe('resolveSpecifier', () => {
    test('adds .js for emitted module files', () => {
        const emittedFiles = new Set(['feature.js']);

        expect(resolveSpecifier('/repo/dist', '/repo/dist/index.js', './feature', emittedFiles)).toBe('./feature.js');
    });

    test('adds /index.js for emitted directory indexes', () => {
        const emittedFiles = new Set(['feature/index.js']);

        expect(resolveSpecifier('/repo/dist', '/repo/dist/index.js', './feature', emittedFiles)).toBe(
            './feature/index.js',
        );
    });

    test('leaves explicit extensions and unresolved specifiers unchanged', () => {
        const emittedFiles = new Set(['feature.js']);

        expect(resolveSpecifier('/repo/dist', '/repo/dist/index.js', './feature.js', emittedFiles)).toBe(
            './feature.js',
        );
        expect(resolveSpecifier('/repo/dist', '/repo/dist/index.js', './missing', emittedFiles)).toBe('./missing');
    });
});

describe('smokeDistImports', () => {
    test('smoke imports every publishable package with Bun', async () => {
        const calls: Array<{ command: string; args: string[] }> = [];
        const spawn = ((command: string, args: string[]) => {
            calls.push({ command, args });
            return { status: 0, stdout: '', stderr: '' };
        }) as typeof spawnSync;

        await smokeDistImports(
            [
                pkg('@gobing-ai/ts-utils', 'packages/utils'),
                pkg('@gobing-ai/ts-runtime', 'packages/runtime', {
                    dependencies: { '@gobing-ai/ts-utils': 'workspace:*' },
                }),
                pkg('@gobing-ai/ts-db', 'packages/db', { dependencies: { '@gobing-ai/ts-runtime': 'workspace:*' } }),
                pkg('@gobing-ai/ts-infra', 'packages/infra', {
                    dependencies: { '@gobing-ai/ts-db': 'workspace:*' },
                }),
            ],
            spawn,
        );

        expect(calls.map((call) => call.command)).toEqual(['bun', 'bun', 'bun', 'bun', 'node']);
        expect(calls[0].args.join(' ')).toContain('./packages/utils/dist/index.js');
        expect(calls[3].args.join(' ')).toContain('./packages/infra/dist/index.js');
        expect(calls[4].args.join(' ')).toContain('./packages/db/dist/index.js');
    });

    test('reports command output when smoke import fails', () => {
        const spawn = (() => ({ status: 1, stdout: '', stderr: 'module not found' })) as typeof spawnSync;

        expect(() =>
            smokeImport('node', ['-e', `import("./missing${emittedExtension}")`], 'missing package', spawn),
        ).toThrow('module not found');
    });
});

describe('workspace scripts', () => {
    test('runs publishable packages in dependency order', async () => {
        const calls: Array<{ command: string; args: string[] }> = [];
        const spawn = ((command: string, args: string[]) => {
            calls.push({ command, args });
            return { status: 0, stdout: '', stderr: '' };
        }) as typeof spawnSync;

        await runWorkspaceScript(
            [
                pkg('@gobing-ai/ts-db', 'packages/db', { dependencies: { '@gobing-ai/ts-runtime': 'workspace:*' } }),
                pkg('@gobing-ai/ts-runtime', 'packages/runtime'),
            ],
            'typecheck',
            spawn,
        );

        expect(calls.map((call) => call.args)).toEqual([
            ['run', '--filter', '@gobing-ai/ts-runtime', 'typecheck'],
            ['run', '--filter', '@gobing-ai/ts-db', 'typecheck'],
        ]);
    });

    test('build runs package builds before smoke imports', async () => {
        const calls: string[] = [];
        const spawn = ((command: string, args: string[]) => {
            calls.push(`${command} ${args.join(' ')}`);
            return { status: 0, stdout: '', stderr: '' };
        }) as typeof spawnSync;

        const root = await mkdtemp(join(tmpdir(), 'ts-libs-build-order-'));
        try {
            await buildPackages(
                [
                    pkg('@gobing-ai/ts-utils', join(root, 'utils')),
                    pkg('@gobing-ai/ts-runtime', join(root, 'runtime'), {
                        dependencies: { '@gobing-ai/ts-utils': 'workspace:*' },
                    }),
                    pkg('@gobing-ai/ts-db', join(root, 'db'), {
                        dependencies: { '@gobing-ai/ts-runtime': 'workspace:*' },
                    }),
                ],
                spawn,
            );

            expect(calls).toEqual([
                'bun run --filter @gobing-ai/ts-utils build',
                'bun run --filter @gobing-ai/ts-runtime build',
                'bun run --filter @gobing-ai/ts-db build',
                `bun -e const p = "./${root}/utils/dist/index.js"; await import(p)`,
                `bun -e const p = "./${root}/runtime/dist/index.js"; await import(p)`,
                `bun -e const p = "./${root}/db/dist/index.js"; await import(p)`,
                `node -e const p = "./${root}/db/dist/index.js"; import(p)`,
            ]);
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });

    test('clean removes workspace dist directories', async () => {
        const root = await mkdtemp(join(tmpdir(), 'ts-libs-clean-'));
        try {
            const packageDir = join(root, 'packages', 'utils');
            const distDir = join(packageDir, 'dist');
            await mkdir(distDir, { recursive: true });
            await writeFile(join(distDir, 'stale.js'), 'export const stale = true;\n');

            await cleanPackages([pkg('@gobing-ai/ts-utils', packageDir)]);

            await expect(readFile(join(distDir, 'stale.js'), 'utf-8')).rejects.toThrow();
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    });

    test('typecheck delegates to the workspace script runner', async () => {
        const calls: string[] = [];
        const spawn = ((command: string, args: string[]) => {
            calls.push(`${command} ${args.join(' ')}`);
            return { status: 0, stdout: '', stderr: '' };
        }) as typeof spawnSync;

        await typecheckPackages([pkg('@gobing-ai/ts-utils', 'packages/utils')], spawn);

        expect(calls).toEqual(['bun run --filter @gobing-ai/ts-utils typecheck']);
    });

    test('fails when a publishable package is missing a required script', async () => {
        await expect(
            runWorkspaceScript([pkg('@gobing-ai/ts-utils', 'packages/utils', { scripts: {} })], 'build'),
        ).rejects.toThrow('missing required "build" script');
    });

    test('reports package script failures with package context', async () => {
        const spawn = (() => ({ status: 1, stdout: '', stderr: '' })) as typeof spawnSync;

        await expect(
            runWorkspaceScript([pkg('@gobing-ai/ts-utils', 'packages/utils')], 'build', spawn),
        ).rejects.toThrow('Failed to run "build" for @gobing-ai/ts-utils');
    });
});

describe('path helpers', () => {
    test('returns package dist entry paths', () => {
        expect(packageEntryPath(pkg('@gobing-ai/ts-utils', 'packages/utils'))).toBe('./packages/utils/dist/index.js');
    });

    test('normalizes platform separators to posix', () => {
        expect(toPosix('a\\b\\c')).toBe('a/b/c');
    });
});
