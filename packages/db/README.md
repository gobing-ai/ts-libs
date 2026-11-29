# @gobing-ai/ts-db

A **drizzle-free database facade**: typed DAOs over Bun SQLite / Cloudflare D1, a small predicate query spec, single-source-of-truth tables, and migration tooling. Drizzle ORM powers it internally but never appears in your application code — so the storage layer is swappable without touching call sites.

> **v0.2.x is a breaking redesign from 0.1.x.** The public `DbClient` interface and `adapter.getDb()` are removed; DAOs now take a `DbAdapter`; `where`/`orderBy` use a ts-db predicate spec instead of drizzle expressions. See [Migrating from 0.1.x](#migrating-from-01x).

## Overview

Data-access code imports the main `@gobing-ai/ts-db` facade; schema definitions import
`@gobing-ai/ts-db/schema`. Consumer code never imports `drizzle-orm` directly, which keeps the
storage engine swappable and the query surface small and auditable. Two tiers, your choice:

- **Structured tier** (`EntityDao`) — typed `create`/`createMany`/`upsert`/`findById`/`findBy`/`update`/`delete`/`list`/`listByCursor`/`count`, filtered by a small predicate spec (`{ col, op, value }`).
- **Raw tier** (`BaseDao`) — `query`/`one`/`tx` for table-agnostic access; ETL/analytics/reporting DAOs extend this directly.
- **String-SQL escape** (`adapter.exec`/`run`/`queryFirst`/`queryAll`) — for DDL and dynamic identifiers only.

| Component | Purpose |
|-----------|---------|
| `createDbAdapter` / `DbAdapter` | Construction + lifecycle + string-SQL escape + atomic batch; exposes an internal typed db to the DAO layer only |
| `BunSqliteAdapter` | Bun SQLite implementation with statement caching and WAL pragmas (`@gobing-ai/ts-db/bun-sqlite`) |
| `D1Adapter` | Cloudflare D1 implementation (`@gobing-ai/ts-db/d1`; no `@cloudflare/workers-types` dependency) |
| `BaseDao` | Raw tier — `query`/`one`/`tx`, drizzle-free signatures |
| `EntityDao` | Structured CRUD — predicate filters, soft delete, RETURNING, batch, upsert, cursor pagination, composite PK |
| `defineTable` | Single source of truth — one table → drizzle table + derived zod insert/select schemas (`@gobing-ai/ts-db/schema`; optional peers) |
| `Predicate` / `ListSpec` / `OrderTerm` | The drizzle-free query vocabulary |
| `QueueJobDao` | Job queue persistence — `enqueue`, `claimReady`, `markCompleted`, `failExpiredJobs` |
| `InboxMessageDao` | Durable inter-agent message persistence (`@gobing-ai/ts-db/inbox`) |
| `ResourceLeaseDao` | Cross-process resource admission — expiring lease rows, `tryAcquire`/`renew`/`release`/`listLive` |
| `applyMigrations` | Drizzle migration runner (file-based + embedded fallback) |
| `schema` helpers | `standardColumns`, `appendOnlyColumns`, soft-delete columns (`@gobing-ai/ts-db/schema`) |
| `SpanContext` | Re-exported from `@gobing-ai/ts-runtime` for telemetry |

### Optional peers (validation)

`defineTable`'s `insertSchema`/`selectSchema` and DAO validation require the **optional** peers `zod` and `drizzle-zod`. Install them only if you use validation; the DAOs and queries work without them.

### Migrating from 0.1.x

- `adapter.getDb()` → `adapter.db` (internal typed db; rarely needed directly).
- `new SomeDao(adapter.getDb())` → `new SomeDao(adapter)` — DAOs now take the adapter, not a db handle.
- `EntityDao` PK arg accepts an array: `super(adapter, table, [table.id], 'name')` (enables composite PKs).
- `BaseDao.withTransaction` → `tx`.
- `list({ where: eq(col, v) })` → `list({ where: { col, op: 'eq', value: v } })`.
- `count(eq(col, v))` → `count({ col, op: 'eq', value: v })`.
- `create`/`update` use `RETURNING`, so returned rows include DB-defaulted columns.

## Architecture

```mermaid
classDiagram
    class DbAdapter {
        <<interface>>
        +db InternalDb (internal)
        +exec(sql) void
        +run(sql, ...params) void
        +queryFirst(sql, ...params) T?
        +queryAll(sql, ...params) T[]
        +batch(operations) void
        +close() void
    }

    class BunSqliteAdapter {
        -Database sqlite
        -drizzleDb
        -stmtCache
        +getDrizzleDb()
    }

    class D1Adapter {
        -binding
        -drizzleDb
        +getBinding()
    }

    class BaseDao {
        <<abstract>>
        #db
        +now() number
        +tx(fn) T
        +query(table, spec) T[]
        +one(table, where) T?
    }

    class EntityDao {
        +create(data) TSelect
        +createMany(rows) TSelect[]
        +upsert(data, conflict) TSelect
        +findById(id) TSelect?
        +update(id, data) TSelect?
        +delete(id, soft?) TSelect?
        +findBy(column, value) TSelect?
        +list(spec) TSelect[]
        +listByCursor(spec) Page
        +count(where?) number
    }

    class QueueJobDao {
        +enqueue(type, payload, opts?) string
        +enqueueBatch(jobs) string[]
        +claimReady(batchSize) QueueJobRecord[]
        +markProcessing(ids) void
        +markCompleted(id) void
        +markFailed(id, attempts, error) void
        +markForRetry(id, attempts, error, nextRetryAt) void
        +resetStuckJobs(timeout) number
        +failExpiredJobs() number
        +getStats() QueueStats
    }

    class InboxMessageDao {
        +enqueue(fromId, toId, body, inReplyTo?) string
        +drainPending(toId) InboxMessage[]
        +markDelivered(msgId) void
        +markFailed(msgId, error) void
        +inbox(toId, limit?, offset?) InboxMessage[]
        +countPending(toId) number
    }

    class ColumnHelpers {
        +standardColumns
        +standardColumnsWithSoftDelete
        +appendOnlyColumns
    }

    class QueueJobsTable {
        +queueJobs
    }

    class InboxMessagesTable {
        +inboxMessages
    }

    class MigrationRunner {
        +applyMigrations(adapter, opts?) void
    }

    class EmbeddedMigrations {
        +embeddedMigrations EmbeddedMigration[]
    }

    DbAdapter <|.. BunSqliteAdapter : implements
    DbAdapter <|.. D1Adapter : implements
    BaseDao <|-- EntityDao : extends
    EntityDao <|-- QueueJobDao : extends
    EntityDao <|-- InboxMessageDao : extends
    QueueJobDao --> QueueJobsTable : "uses"
    InboxMessageDao --> InboxMessagesTable : "uses"
    MigrationRunner --> EmbeddedMigrations : "uses"
    MigrationRunner --> BunSqliteAdapter : "requires"
```

## How It Works

### Adapter pattern

`createDbAdapter()` selects the correct implementation based on driver config:

```ts
import { createDbAdapter } from '@gobing-ai/ts-db';

// Bun SQLite (in-memory)
const adapter = await createDbAdapter({ driver: 'bun-sqlite', url: ':memory:' });

// Bun SQLite (file-based with pragmas)
const adapter = await createDbAdapter({
    driver: 'bun-sqlite',
    url: './data/app.db',
    pragmas: { journalMode: 'PRAGMA journal_mode = WAL' },
});

// Cloudflare D1
const adapter = await createDbAdapter({ driver: 'd1', binding: env.DB });
```

All adapters implement the same `DbAdapter` interface:

```ts
await adapter.exec('CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT)');
await adapter.run('INSERT INTO users VALUES (?, ?)', 'u1', 'Alice');
const user = await adapter.queryFirst<{ name: string }>('SELECT name FROM users WHERE id = ?', 'u1');
const all = await adapter.queryAll<{ name: string }>('SELECT name FROM users');
```

```ts
// Atomic multi-statement batch — all succeed or all roll back (ADR-020)
await adapter.batch([
    { sql: 'INSERT INTO users VALUES (?, ?)', params: ['u2', 'Bob'] },
    { sql: 'UPDATE counters SET count = count + 1 WHERE name = ?', params: ['users'] },
]);
```
### EntityDao — CRUD with soft delete

Define a table through the schema subpath, extend `EntityDao`, get full CRUD for free:

```ts
import { type DbAdapter, EntityDao } from '@gobing-ai/ts-db';
import { defineTable, standardColumns, text } from '@gobing-ai/ts-db/schema';

const users = defineTable('users', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    ...standardColumns,
}).table;

class UsersDao extends EntityDao<typeof users, typeof users.id> {
    constructor(adapter: DbAdapter) {
        super(adapter, users, [users.id], 'users');
    }

    async findByEmail(email: string) {
        return this.findBy(users.email, email);
    }
}

// Usage
const dao = new UsersDao(adapter);
const user = await dao.create({ id: 'u1', name: 'Alice', email: 'a@test.com' });
const found = await dao.findById('u1');
const updated = await dao.update('u1', { name: 'Alice Updated' });
const page = await dao.list({ limit: 20, offset: 0 });
const total = await dao.count();
await dao.delete('u1'); // soft delete if table has `inUsed` column
```

**Soft delete** is automatic for tables with an `inUsed` column (from `standardColumnsWithSoftDelete`). Call `findById(id, true)` to include soft-deleted records.

### QueueJobDao — job queue persistence

```ts
import { QueueJobDao } from '@gobing-ai/ts-db';

const queue = new QueueJobDao(adapter);

// Enqueue — maxRetries is a total attempt budget, not retries after the first:
// 5 means up to 5 attempts, and `maxRetries: 1` runs the job once with no retry.
// timeoutMs is the per-job execution policy: a positive ms deadline, or explicit
// `null` = unlimited (omitted = inherit the consumer default).
const jobId = await queue.enqueue('send-email', { to: 'user@test.com' }, { maxRetries: 5, timeoutMs: 60_000 });

// Consumer: claim ready jobs atomically. claimReady leases each job (mints an
// attempt token); renew the lease while the handler runs, then ack with the
// token — fenced acks are ignored if ownership was lost mid-run.
const jobs = await queue.claimReady(10, { leaseMs: 30_000 });
await queue.renewLease(jobs[0].id, jobs[0].attemptToken, 30_000);

for (const job of jobs) {
    try {
        await processJob(job);
        await queue.markCompleted(job.id, job.attemptToken);
    } catch (error) {
        if (job.attempts >= job.maxRetries) {
            await queue.markFailed(job.id, job.attempts + 1, String(error), job.attemptToken);
        } else {
            const retryAt = Date.now() + Math.pow(2, job.attempts) * 1000;
            await queue.markForRetry(job.id, job.attempts + 1, String(error), retryAt, job.attemptToken);
        }
    }
}

// Maintenance
await queue.resetStuckJobs(30_000); // reset stuck after 30s
await queue.failExpiredJobs(); // fail expired TTL jobs

const stats = await queue.getStats();
// → { pending: 5, processing: 2, completed: 100, failed: 3 }
```

**Delivery semantics:** the lease path is **at-least-once, never exactly-once**. A
claimed job whose lease expires (crash, lost renewal, stalled event loop) becomes
claimable again and will execute a second time; the attempt token only fences the
*ack* (a stale `markCompleted`/`markFailed` from the lost owner is ignored), it
does not fence execution. Handlers must therefore be idempotent or carry their own
dedup key — assume any claimed job can run more than once under failure.

### InboxMessageDao — durable inter-agent messages

`InboxMessageDao` persists directed messages for team-mode or multi-agent workflows. It lives on the
`@gobing-ai/ts-db/inbox` subpath so consumers can depend on the inbox surface without pulling schema
helpers.

```ts
import { InboxMessageDao } from '@gobing-ai/ts-db/inbox';

const inbox = new InboxMessageDao(adapter);

// Operator sends a task to an agent.
const msgId = await inbox.enqueue(null, 'coder', 'Please inspect packages/db');

// Agent process startup/live-injection path atomically drains queued work.
const pending = await inbox.drainPending('coder');
for (const msg of pending) {
    try {
        await injectIntoAgentStdin(`[task from=${msg.fromId ?? 'operator'} id=${msg.id}] ${msg.body}`);
        await inbox.markDelivered(msg.id);
    } catch (error) {
        await inbox.markFailed(msg.id, String(error));
    }
}

const history = await inbox.inbox('coder', 20);
const queued = await inbox.countPending('coder');
```


#### Structural event sink

`InboxMessageDao` accepts an optional `InboxMessageEventSink` via the second constructor
argument. The DAO depends only on the structural port (`InboxMessageEventSink` is a plain
interface); it does **not** import `@gobing-ai/ts-infra` or `EventBus`. This follows the
`ProcessEventSink` pattern from ADR-013.

```ts
import { type BusLifecycleEvents, EventBus } from '@gobing-ai/ts-infra';
import { InboxMessageDao, type InboxMessageEvents } from '@gobing-ai/ts-db/inbox';

// Pass an EventBus directly as the structural sink — no adapter class needed.
const lifecycleBus = new EventBus<BusLifecycleEvents>();
const events = new EventBus<InboxMessageEvents>({ lifecycleBus });
const inbox = new InboxMessageDao(adapter, { events });
events.on('message.enqueued', (detail) => {
    console.log(`message ${detail.id} from ${detail.fromId ?? 'operator'} to ${detail.toId}`);
});
```

**Events emitted** (after the corresponding database mutation succeeds):

|Event|Trigger|Key payload fields|
|---|---|---|
|`message.enqueued`|`enqueue` succeeds|`id`, `fromId`, `toId`, `inReplyTo?`|
|`message.injected`|`drainPending` returns rows|`id`, `toId`, `inReplyTo?`, `injectAttempts`|
|`message.delivered`|`markDelivered` succeeds|`id`, `toId`, `deliveredAt`|
|`message.failed`|`markFailed` succeeds|`id`, `toId`, `error`|

Omitting the sink preserves the existing contract — no no-op object is allocated and no
event infrastructure is required.

Event delivery is best-effort and never changes the result of an already-committed mutation:
the DAO does not await observers and contains synchronous throws or rejected thenables. Lifecycle
observers can persist event payloads, so message bodies are deliberately excluded. The required
`message.failed.error` field may be persisted; callers must pass a pre-redacted error string.

The `inbox_messages` table is additive and included in embedded migrations. It stores `from_id`,
`to_id`, `body`, `status`, optional reply linkage, delivery timestamp, injection attempts, and the
last injection error. The indexed access path is `(to_id, status)` for efficient pending drains.

### ResourceLeaseDao — cross-process resource admission

A lease is one held slot on a named resource. `(resource, holder)` is the row identity and
`expires_at` is the liveness fact, so a crashed holder's slot comes back on its own and no lock
server is involved.

```ts
import { ResourceLeaseDao } from '@gobing-ai/ts-db';

const leases = new ResourceLeaseDao(adapter);

const seat = await leases.tryAcquire({ resource: 'colab-gpu', max: 1, holder: 'run-42', ttlMs: 30 * 60_000 });
if (!seat.admitted) {
    console.log(`${seat.held}/${seat.max} held by ${seat.holders.join(', ')}`);
} else {
    await leases.renew('colab-gpu', 'run-42', 30 * 60_000); // keep it live
    await leases.release('colab-gpu', 'run-42');            // idempotent
}
```

- `tryAcquire` renews the caller's own live row first, then reclaims expired rows, then attempts ONE
  conditional `INSERT … SELECT … WHERE (live count) < max ON CONFLICT DO NOTHING RETURNING *`. The
  single statement carries the bound on every adapter — no `BEGIN IMMEDIATE`, no in-process map, and
  concurrent processes never exceed `max`.
- `max` and `ttlMs` must be positive integers; anything else throws `RangeError`.
- `renew` returns `false` when the lease was lost; `release` returns whether a live row was removed;
  `releaseByOwner(ownerRef)` removes and counts an owner's live slots; `listLive({ resource? })` hides
  expired rows.
- Liveness is evaluated against one `now` per call (injectable through `withClock` in tests).
- The table ships as embedded migration `0015_resource_leases`, indexed on `(resource, expires_at)`.

### Migrations

```ts
import { applyMigrations } from '@gobing-ai/ts-db';
import { BunSqliteAdapter } from '@gobing-ai/ts-db/bun-sqlite';

const adapter = new BunSqliteAdapter({ databaseUrl: './data/app.db' });

// Applies pending migrations from drizzle/ folder (file-based)
// Falls back to embedded SQL if no folder exists (compiled binaries, CF Workers)
await applyMigrations(adapter);

// Safe to call on every startup — already-applied migrations are skipped
```

### Schema helpers

```ts
import {
    defineTable,
    inboxMessages,
    queueJobs,
    standardColumns,
    standardColumnsWithSoftDelete,
    text,
} from '@gobing-ai/ts-db/schema';

// Standard columns (createdAt, updatedAt)
const docs = defineTable('docs', {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    ...standardColumns,
}).table;

// With soft delete (adds inUsed column)
const projects = defineTable('projects', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ...standardColumnsWithSoftDelete,
}).table;

// queue_jobs table is pre-built for use with QueueJobDao

// inbox_messages table is pre-built for use with InboxMessageDao
```

## Usage

### Install

```bash
bun add @gobing-ai/ts-db drizzle-orm
bun add -D drizzle-kit
```

### Define your schema

```ts
// src/schema.ts
import { defineTable, standardColumns, text } from '@gobing-ai/ts-db/schema';

export const todos = defineTable('todos', {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    done: text('done').notNull().default('0'),
    ...standardColumns,
}).table;
```

### Create a DAO

```ts
// src/todos-dao.ts
import type { DbAdapter } from '@gobing-ai/ts-db';
import { EntityDao } from '@gobing-ai/ts-db';
import { todos } from './schema';

export class TodosDao extends EntityDao<typeof todos, typeof todos.id> {
    constructor(adapter: DbAdapter) {
        super(adapter, todos, [todos.id], 'todos');
    }

    async findPending() {
        return this.findAllBy(todos.done, '0');
    }

    async markDone(id: string) {
        return this.update(id, { done: '1' });
    }
}
```

### Wire it up

```ts
// src/index.ts
import { createDbAdapter, applyMigrations } from '@gobing-ai/ts-db';
import { TodosDao } from './todos-dao';

const adapter = await createDbAdapter({ driver: 'bun-sqlite', url: ':memory:' });
await applyMigrations(adapter);

const todos = new TodosDao(adapter);

await todos.create({ id: '1', title: 'Learn ts-db' });
await todos.create({ id: '2', title: 'Build something' });

const pending = await todos.findPending();
// → [{ id: '1', ... }, { id: '2', ... }]

await todos.markDone('1');
```

### Running with Bun

```bash
# Generate migrations
bun drizzle-kit generate

# Apply at startup
bun run src/index.ts
```
