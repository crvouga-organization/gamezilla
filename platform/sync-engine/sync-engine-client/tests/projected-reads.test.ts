import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { attachQueryProjector } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { computeLocalScopeHash } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import { createSqlWatch } from '@platform/sync-engine-snapshots-client/sql-watch';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

const env = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: null,
  isAnon: true,
  now: () => new Date(0),
  createId: () => 'id',
};

test('only direct table reads are projected, respecting bindings, table order and shared limit', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    const query = defineQuery({
      hydrates: ['a', 'z'],
      name: 'direct',
      limit: 1,
      run: async (ctx) => ({
        z: await ctx.db.query(sql`SELECT ${ctx.env.actorId} AS id`),
        a: await ctx.db.query(sql`SELECT 2 AS id`),
      }),
    });
    const args = { db, env, params: {}, query };
    const expected = hashQueryTables({ z: [{ id: 'alice' }], a: [] });
    expect(await computeLocalScopeHash(args)).toBe(expected);
    let projections = 0;
    attachQueryProjector(db, {
      version: () => '',
      read: async ({ projection }) => {
        projections++;
        expect(projection).toEqual({
          kind: 'hash',
          limit: 1,
          tables: [
            ['z', { sql: 'SELECT ? AS id', values: ['alice'] }],
            ['a', { sql: 'SELECT 2 AS id', values: [] }],
          ],
        });
        return projections === 1 ? expected : [{ '1': 1 }];
      },
    });
    expect(await computeLocalScopeHash(args)).toBe(expected);
    expect(await computeLocalScopeHash(args)).toBe(expected);
    const dynamic = defineQuery({
      hydrates: ['a'],
      name: 'derived',
      run: async (ctx) => {
        const rows = await ctx.db.query(sql`SELECT 3 AS id`);
        return { a: rows.map((row) => ({ id: Number(row['id']) + 1 })) };
      },
    });
    expect(await computeLocalScopeHash({ ...args, query: dynamic })).toBe(
      hashQueryTables({ a: [{ id: 4 }] })
    );
    expect(projections).toBe(2);
  } finally {
    await db.disconnect();
  }
});

test('wrapped watches reuse moved rows, suppress empty patches and reload on stale bases', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  const bus = createTableChangeBus();
  const first = [{ id: 1 }, { id: 2 }];
  let version = 0;
  const replies: unknown[] = [
    first,
    { base: '1', length: 2, changes: [] },
    {
      base: '2',
      length: 3,
      changes: [
        [0, 1],
        [1, 0],
        [2, { id: 3 }],
      ],
    },
    { base: 'wrong', length: 0, changes: [] },
  ];
  attachQueryProjector(db, {
    version: () => String(++version),
    read: async ({ projection }) =>
      projection.kind === 'watch' ? replies.shift() : null,
  });
  const watch = createSqlWatch({
    db: createTableChangeSqlClient(db, bus),
    bus,
    query: sql<{ id: number }>`SELECT 4 AS id`,
    timers: createHarnessClock().timers,
  });
  let notifications = 0;
  watch.subscribe(() => notifications++);
  async function settle() {
    for (let i = 0; i < 50 && !watch.isCurrent(); i++) await Promise.resolve();
    expect(watch.isCurrent()).toBe(true);
  }
  try {
    await settle();
    expect(watch.getSnapshot()).toBe(first);
    bus.emit(['any']);
    await settle();
    expect(watch.getSnapshot()).toBe(first);
    expect(notifications).toBe(1);
    bus.emit(['any']);
    await settle();
    expect(watch.getSnapshot()[0]).toBe(first[1]);
    expect(watch.getSnapshot()[1]).toBe(first[0]);
    expect(watch.getSnapshot()[2]).toEqual({ id: 3 });
    bus.emit(['any']);
    await settle();
    expect(watch.getSnapshot()).toEqual([{ id: 4 }]);
    expect(notifications).toBe(3);
  } finally {
    watch.close();
    await db.disconnect();
  }
});
