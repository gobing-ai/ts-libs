import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Drizzle schema for the `resource_leases` table (ts-libs task 1483 / ADR-156).
 *
 * A lease is a cross-process admission slot for a named resource: `(resource, holder)` is the
 * identity of one held slot, `expires_at` is the liveness fact, and a crashed holder's row simply
 * stops being live. There is no `id` and no soft state — a row IS a held slot, so its removal is
 * the release.
 */
export const resourceLeases = sqliteTable(
    'resource_leases',
    {
        /** Resource name the slot is admitted against (e.g. `replicate:4`, `colab-gpu:1`). */
        resource: text('resource').notNull(),
        /** Stable identity of the holder (a pid/run composite the caller chooses). */
        holder: text('holder').notNull(),
        /** Optional opaque owner reference, so a process can release all of its own slots. */
        ownerRef: text('owner_ref'),
        /** Epoch ms the slot was first acquired. */
        acquiredAt: integer('acquired_at').notNull(),
        /** Epoch ms the slot was last renewed (equals acquiredAt on a fresh acquire). */
        renewedAt: integer('renewed_at').notNull(),
        /** Epoch ms after which the slot is no longer live; reclaim happens lazily. */
        expiresAt: integer('expires_at').notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.resource, table.holder] }),
        index('resource_leases_liveness_idx').on(table.resource, table.expiresAt),
    ],
);
