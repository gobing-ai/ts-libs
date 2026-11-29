import type { DbAdapter } from './adapter';
import { BaseDao } from './base-dao';

/** One held lease row, epoch-ms times. */
export interface ResourceLease {
    resource: string;
    holder: string;
    ownerRef: string | null;
    acquiredAt: number;
    renewedAt: number;
    expiresAt: number;
}

/** Arguments for {@link ResourceLeaseDao.tryAcquire}. */
export interface ResourceLeaseAcquireInput {
    /** Resource name the slot is admitted against. */
    resource: string;
    /** Maximum live slots for this resource. */
    max: number;
    /** Identity of the asking holder. */
    holder: string;
    /** Lease length in ms; the slot stops being live at `now + ttlMs` unless renewed. */
    ttlMs: number;
    /** Optional owner reference for bulk release. */
    ownerRef?: string;
}

/** Result of {@link ResourceLeaseDao.tryAcquire}. */
export type ResourceLeaseAcquireResult =
    | { admitted: true; lease: ResourceLease; reclaimed: string[] }
    | { admitted: false; held: number; max: number; holders: string[] };

/** Row shape as it comes back from SQLite (snake_case, integers). */
interface ResourceLeaseRow {
    resource: string;
    holder: string;
    owner_ref: string | null;
    acquired_at: number;
    renewed_at: number;
    expires_at: number;
}

/** Map a raw row to the public record. */
function toLease(row: ResourceLeaseRow): ResourceLease {
    return {
        resource: row.resource,
        holder: row.holder,
        ownerRef: row.owner_ref,
        acquiredAt: row.acquired_at,
        renewedAt: row.renewed_at,
        expiresAt: row.expires_at,
    };
}

/** Refuse a non-positive-integer bound; a silent coercion here would break the invariant. */
function assertPositiveInteger(value: unknown, label: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        throw new RangeError(`${label} must be a positive integer; received ${String(value)}`);
    }
    return value;
}

/**
 * Cross-process resource admission through expiring lease rows (ts-libs task 1483 / ADR-156).
 *
 * The `max` bound is carried by ONE conditional `INSERT … SELECT … WHERE (live count) < ?max
 * ON CONFLICT DO NOTHING RETURNING *`. A single statement is atomic on every adapter (bun-sqlite's
 * WAL `busy_timeout` waits out a concurrent writer; D1 serializes statements), so no
 * `BEGIN IMMEDIATE`, no in-process map and no count-then-insert in app code.
 *
 * Liveness is `expires_at > now`: an expired row is deleted lazily by the next acquire, which is how
 * a crashed holder's slot comes back. `now` is read once per call and bound as a parameter so every
 * statement in that call agrees on what "live" means.
 *
 * Extends `BaseDao`, not `EntityDao`: `EntityTable` requires `createdAt`/`updatedAt` columns, and the
 * specified schema deliberately has neither (a lease is its timestamps, and none of the inherited
 * CRUD applies to a row whose removal IS the release).
 */
export class ResourceLeaseDao extends BaseDao {
    /** Table name, exposed for callers that build their own statements. */
    static readonly TABLE = 'resource_leases';

    /** Public constructor: `BaseDao`'s is protected, and consumers construct this DAO directly. */
    constructor(adapter: DbAdapter) {
        super(adapter);
    }

    /** Current epoch ms; injectable in tests through {@link ResourceLeaseDao.withClock}. */
    private clock: () => number = () => Date.now();

    /** Test seam: replace the clock (chainable, returns the same DAO instance). */
    withClock(clock: () => number): this {
        this.clock = clock;
        return this;
    }

    /**
     * Try to take a slot on `resource`.
     *
     * Order is load-bearing: renew the caller's own live row first (so a re-entrant caller never
     * competes with itself), then reclaim expired rows, then attempt the single conditional insert.
     */
    async tryAcquire(input: ResourceLeaseAcquireInput): Promise<ResourceLeaseAcquireResult> {
        const max = assertPositiveInteger(input.max, 'max');
        const ttlMs = assertPositiveInteger(input.ttlMs, 'ttlMs');
        const now = this.clock();
        const expiresAt = now + ttlMs;

        const renewed = await this.adapter.queryAll<ResourceLeaseRow>(
            `UPDATE resource_leases SET renewed_at = ?1, expires_at = ?2
             WHERE resource = ?3 AND holder = ?4 AND expires_at > ?1
             RETURNING *`,
            now,
            expiresAt,
            input.resource,
            input.holder,
        );
        const own = renewed[0];
        if (own !== undefined) return { admitted: true, lease: toLease(own), reclaimed: [] };

        const reclaimedRows = await this.adapter.queryAll<{ holder: string }>(
            `DELETE FROM resource_leases WHERE resource = ?1 AND expires_at <= ?2 RETURNING holder`,
            input.resource,
            now,
        );
        const reclaimed = reclaimedRows.map((row) => row.holder);

        const inserted = await this.adapter.queryAll<ResourceLeaseRow>(
            `INSERT INTO resource_leases (resource, holder, owner_ref, acquired_at, renewed_at, expires_at)
             SELECT ?1, ?2, ?3, ?4, ?4, ?5
             WHERE (SELECT COUNT(*) FROM resource_leases
                    WHERE resource = ?1 AND expires_at > ?4) < ?6
             ON CONFLICT (resource, holder) DO NOTHING
             RETURNING *`,
            input.resource,
            input.holder,
            input.ownerRef ?? null,
            now,
            expiresAt,
            max,
        );
        const taken = inserted[0];
        if (taken !== undefined) return { admitted: true, lease: toLease(taken), reclaimed };

        const holders = await this.adapter.queryAll<{ holder: string }>(
            `SELECT holder FROM resource_leases WHERE resource = ?1 AND expires_at > ?2 ORDER BY holder`,
            input.resource,
            now,
        );
        return {
            admitted: false,
            held: holders.length,
            max,
            holders: holders.map((row) => row.holder),
        };
    }

    /** Extend a held slot. `false` means the row is gone or expired — the lease was lost. */
    async renew(resource: string, holder: string, ttlMs: number): Promise<boolean> {
        const ttl = assertPositiveInteger(ttlMs, 'ttlMs');
        const now = this.clock();
        const rows = await this.adapter.queryAll<{ holder: string }>(
            `UPDATE resource_leases SET renewed_at = ?1, expires_at = ?2
             WHERE resource = ?3 AND holder = ?4 AND expires_at > ?1
             RETURNING holder`,
            now,
            now + ttl,
            resource,
            holder,
        );
        return rows.length > 0;
    }

    /** Release one slot; idempotent. Returns whether a live row was removed. */
    async release(resource: string, holder: string): Promise<boolean> {
        const rows = await this.adapter.queryAll<{ holder: string }>(
            `DELETE FROM resource_leases WHERE resource = ?1 AND holder = ?2 AND expires_at > ?3 RETURNING holder`,
            resource,
            holder,
            this.clock(),
        );
        return rows.length > 0;
    }

    /** Release every live slot an owner reference holds; returns the number removed. */
    async releaseByOwner(ownerRef: string): Promise<number> {
        const rows = await this.adapter.queryAll<{ holder: string }>(
            `DELETE FROM resource_leases WHERE owner_ref = ?1 AND expires_at > ?2 RETURNING holder`,
            ownerRef,
            this.clock(),
        );
        return rows.length;
    }

    /**
     * List live slots, optionally for one resource. Expired rows are hidden, never returned.
     *
     * Named `listLive` rather than the design's `list`: `EntityDao` already owns `list(spec)` with a
     * different shape (`EntityListSpec` → raw rows), and an incompatible override is not expressible.
     */
    async listLive(filter: { resource?: string } = {}): Promise<ResourceLease[]> {
        const now = this.clock();
        const rows =
            filter.resource === undefined
                ? await this.adapter.queryAll<ResourceLeaseRow>(
                      `SELECT * FROM resource_leases WHERE expires_at > ?1 ORDER BY resource, holder`,
                      now,
                  )
                : await this.adapter.queryAll<ResourceLeaseRow>(
                      `SELECT * FROM resource_leases WHERE resource = ?1 AND expires_at > ?2
                       ORDER BY holder`,
                      filter.resource,
                      now,
                  );
        return rows.map(toLease);
    }
}
