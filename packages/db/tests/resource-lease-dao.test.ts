import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BunSqliteAdapter } from '../src/adapters/bun-sqlite';
import { applyMigrations } from '../src/migrate';
import { ResourceLeaseDao } from '../src/resource-lease-dao';

/** The 0015 DDL, applied directly so these tests do not depend on the migration runner. */
const DDL = [
    `CREATE TABLE resource_leases (
        resource TEXT NOT NULL,
        holder TEXT NOT NULL,
        owner_ref TEXT,
        acquired_at INTEGER NOT NULL,
        renewed_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (resource, holder)
    )`,
    'CREATE INDEX resource_leases_liveness_idx ON resource_leases (resource, expires_at)',
];

let adapter: BunSqliteAdapter;
let dao: ResourceLeaseDao;
let clock = 1_000_000;

beforeEach(async () => {
    adapter = new BunSqliteAdapter({ databaseUrl: ':memory:' });
    for (const sql of DDL) await adapter.exec(sql);
    clock = 1_000_000;
    dao = new ResourceLeaseDao(adapter).withClock(() => clock);
});

afterEach(() => {
    adapter.close();
});

describe('ResourceLeaseDao.tryAcquire (R2, AC1)', () => {
    test('two holders at max 1: the second is refused and sees who holds it', async () => {
        const first = await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 60_000 });
        expect(first.admitted).toBeTrue();
        const second = await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'b', ttlMs: 60_000 });
        expect(second).toMatchObject({ admitted: false, held: 1, max: 1, holders: ['a'] });
    });

    test('the same holder re-entering renews its own slot instead of competing', async () => {
        const first = await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 60_000 });
        expect(first.admitted).toBeTrue();
        clock += 30_000;
        const again = await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 60_000 });
        expect(again.admitted).toBeTrue();
        if (!again.admitted) throw new Error('unreachable');
        expect(again.lease.renewedAt).toBe(clock);
        expect(again.lease.expiresAt).toBe(clock + 60_000);
        // The insert path was not taken: still one row, and its acquiredAt is the original one.
        expect(again.lease.acquiredAt).toBe(1_000_000);
        expect(await dao.listLive({ resource: 'gpu' })).toHaveLength(1);
    });

    test('an expired row is reclaimed, reported, and its slot reused (AC2)', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'crashed', ttlMs: 1_000 });
        clock += 5_000;
        const next = await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'b', ttlMs: 60_000 });
        expect(next.admitted).toBeTrue();
        if (!next.admitted) throw new Error('unreachable');
        expect(next.reclaimed).toEqual(['crashed']);
        expect(next.lease.holder).toBe('b');
    });

    test('max is a bound per resource, not global', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 60_000 });
        const otherResource = await dao.tryAcquire({ resource: 'cpu', max: 1, holder: 'a', ttlMs: 60_000 });
        expect(otherResource.admitted).toBeTrue();
    });

    test('a non-positive or fractional max/ttlMs throws RangeError', async () => {
        await expect(dao.tryAcquire({ resource: 'gpu', max: 0, holder: 'a', ttlMs: 1_000 })).rejects.toThrow(
            RangeError,
        );
        await expect(dao.tryAcquire({ resource: 'gpu', max: 1.5, holder: 'a', ttlMs: 1_000 })).rejects.toThrow(
            RangeError,
        );
        await expect(dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 0 })).rejects.toThrow(RangeError);
        await expect(dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: -5 })).rejects.toThrow(RangeError);
    });

    test('ownerRef is stored for later bulk release', async () => {
        const lease = await dao.tryAcquire({ resource: 'gpu', max: 2, holder: 'a', ttlMs: 60_000, ownerRef: 'run-1' });
        expect(lease.admitted).toBeTrue();
        if (!lease.admitted) throw new Error('unreachable');
        expect(lease.lease.ownerRef).toBe('run-1');
    });
});

describe('ResourceLeaseDao renew / release (R3)', () => {
    test('renew extends a live lease and returns false once the lease is lost', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 1_000 });
        clock += 500;
        expect(await dao.renew('gpu', 'a', 5_000)).toBeTrue();
        const lease = (await dao.listLive({ resource: 'gpu' }))[0];
        expect(lease?.expiresAt).toBe(clock + 5_000);

        clock += 10_000; // past expiry
        expect(await dao.renew('gpu', 'a', 5_000)).toBeFalse();
    });

    test('release is idempotent and reports whether a live row was removed', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 60_000 });
        expect(await dao.release('gpu', 'a')).toBeTrue();
        expect(await dao.release('gpu', 'a')).toBeFalse();
        expect(await dao.listLive({ resource: 'gpu' })).toEqual([]);
    });

    test('release skips an already-expired row', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 1_000 });
        clock += 5_000;
        expect(await dao.release('gpu', 'a')).toBeFalse();
    });

    test('releaseByOwner removes only that owner’s live slots and counts them', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 5, holder: 'a', ttlMs: 60_000, ownerRef: 'run-1' });
        await dao.tryAcquire({ resource: 'gpu', max: 5, holder: 'b', ttlMs: 60_000, ownerRef: 'run-1' });
        await dao.tryAcquire({ resource: 'gpu', max: 5, holder: 'c', ttlMs: 60_000, ownerRef: 'run-2' });

        expect(await dao.releaseByOwner('run-1')).toBe(2);
        expect((await dao.listLive({ resource: 'gpu' })).map((lease) => lease.holder)).toEqual(['c']);
        expect(await dao.releaseByOwner('run-1')).toBe(0);
    });

    test('list hides expired rows and can be scoped to one resource', async () => {
        await dao.tryAcquire({ resource: 'gpu', max: 5, holder: 'live', ttlMs: 60_000 });
        await dao.tryAcquire({ resource: 'gpu', max: 5, holder: 'stale', ttlMs: 1_000 });
        await dao.tryAcquire({ resource: 'cpu', max: 5, holder: 'other', ttlMs: 60_000 });
        clock += 5_000;

        expect((await dao.listLive()).map((lease) => lease.holder)).toEqual(['other', 'live']);
        expect((await dao.listLive({ resource: 'gpu' })).map((lease) => lease.holder)).toEqual(['live']);
    });
});

describe('ResourceLeaseDao across processes (R2, AC1)', () => {
    test(
        '8 concurrent processes at max 2 admit exactly 2 and never exceed the bound',
        async () => {
            const dir = mkdtempSync(join(tmpdir(), 'ts-db-lease-'));
            const dbPath = join(dir, 'leases.db');
            const holderCount = 8;
            const max = 2;
            try {
                // Create the schema once from this process, then let 8 children race on the file.
                const setup = new BunSqliteAdapter({ databaseUrl: dbPath });
                for (const sql of DDL) await setup.exec(sql);
                setup.close();

                // The child runs the DAO from a real file: `bun -e` argv handling differs enough that
                // a positional holder is unreliable, and a written file is what a real holder looks like.
                const childPath = join(dir, 'holder.ts');
                await writeFile(
                    childPath,
                    [
                        `import { BunSqliteAdapter } from ${JSON.stringify(join(import.meta.dir, '..', 'src', 'adapters', 'bun-sqlite.ts'))};`,
                        `import { ResourceLeaseDao } from ${JSON.stringify(join(import.meta.dir, '..', 'src', 'resource-lease-dao.ts'))};`,
                        'const holder = process.argv[2] ?? "anon";',
                        `const adapter = new BunSqliteAdapter({ databaseUrl: ${JSON.stringify(dbPath)} });`,
                        'const dao = new ResourceLeaseDao(adapter);',
                        `const result = await dao.tryAcquire({ resource: 'gpu', max: ${max}, holder, ttlMs: 60000 });`,
                        'adapter.close();',
                        "console.log(result.admitted ? 'admitted' : 'refused');",
                    ].join('\n'),
                );
                const children = Array.from({ length: holderCount }, (_, index) =>
                    Bun.spawn(['bun', childPath, `h${String(index)}`], { stdout: 'pipe', stderr: 'pipe' }),
                );
                const outcomes = await Promise.all(
                    children.map(async (child) => {
                        const [out, err] = await Promise.all([
                            new Response(child.stdout).text(),
                            new Response(child.stderr).text(),
                        ]);
                        await child.exited;
                        if (err.trim() !== '') throw new Error(`holder child failed: ${err.trim()}`);
                        return out.trim();
                    }),
                );
                expect(outcomes.filter((value) => value === 'admitted')).toHaveLength(max);
                expect(outcomes.filter((value) => value === 'refused')).toHaveLength(holderCount - max);

                const verify = new BunSqliteAdapter({ databaseUrl: dbPath });
                const live = await verify.queryAll<{ count: number }>(
                    `SELECT COUNT(*) AS count FROM resource_leases WHERE resource = 'gpu' AND expires_at > ?1`,
                    Date.now(),
                );
                verify.close();
                expect(live[0]?.count).toBe(max);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        },
        { timeout: 30_000 },
    );
});

describe('embedded migration 0015_resource_leases', () => {
    test('applies through the migration runner and creates the table', async () => {
        const fresh = new BunSqliteAdapter({ databaseUrl: ':memory:' });
        try {
            await applyMigrations(fresh, {
                logger: { info: () => {}, warn: () => {}, error: () => {} },
            });
            const rows = await fresh.queryAll<{ name: string }>(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'resource_leases'",
            );
            expect(rows).toHaveLength(1);
            const dao = new ResourceLeaseDao(fresh);
            expect((await dao.tryAcquire({ resource: 'gpu', max: 1, holder: 'a', ttlMs: 1_000 })).admitted).toBeTrue();
        } finally {
            fresh.close();
        }
    });
});
