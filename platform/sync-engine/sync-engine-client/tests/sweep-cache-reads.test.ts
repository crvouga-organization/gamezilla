import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { touchScopeMeta } from '@platform/sync-engine-client/merge';
import { buildSweepRequests } from '@platform/sync-engine-client/subscription-cache-keys';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import type { SubscriptionSweepContext } from '@platform/sync-engine-client/subscription-runtime-sweep';
import { saveStamps } from '@platform/sync-engine-client/subscription-runtime-sweep';
import { hashResultSnapshot } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { emptyObjectSchema } from '@platform/sync-engine-shared/standard-schema';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import {
  resultSnapshotWrite,
  upsertSnapshot,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { mergeDepsDouble, unexpectedCall } from './engine-doubles';
import { fakeSqlClient } from './fake-sql-client';

const notes = defineQuery({
  hydrates: ['notes'],
  name: 'notes',
  run: async () => ({ notes: [] }),
});
const total = defineQuery({ name: 'total', result: emptyObjectSchema });

function sweepContext(db: SqlClient): SubscriptionSweepContext {
  return {
    db,
    queryRegistry: { notes, total },
    getMergeDeps: () => mergeDepsDouble(db),
    postQueries: unexpectedCall,
    onError: unexpectedCall,
    onSynced: unexpectedCall,
    ensureBusWatch: () => {},
    isRunning: () => true,
    activity: createScopeActivity(),
    cleanScopes: new Set(),
    pinnedScopes: () => new Set(),
    retention: DEFAULT_RETENTION_LIMITS,
    recordSources: unexpectedCall,
  };
}

function entity(scope: string) {
  return createSweepEntry({ name: 'notes', params: {} }, scope);
}

function result(scope: string) {
  return createSweepEntry({ name: 'total', params: {}, version: 1 }, scope);
}

test.each([
  { entities: 28, results: 4, reads: [28, 4] },
  { entities: 1801, results: 17, reads: [900, 900, 1, 8, 8, 1] },
  { entities: 2, results: 0, reads: [2] },
  { entities: 0, results: 2, reads: [2] },
])(
  'a cold sweep of $entities entities and $results results uses bounded metadata reads',
  async ({ entities, results, reads }) => {
    const sizes: number[] = [];
    const db = fakeSqlClient({
      query: async (statement) => {
        sizes.push(statement.values.length);
        return [];
      },
      run: unexpectedCall,
    });
    const active = [
      ...Array.from({ length: entities }, (_, i) => entity(`e${i}`)),
      ...Array.from({ length: results }, (_, i) => result(`r${i}`)),
    ];
    const requests = await buildSweepRequests(sweepContext(db), active);
    expect(sizes).toEqual([...reads]);
    expect(requests).toHaveLength(active.length);
    expect(
      requests.some((item) => 'lastHash' in item || 'checkpoint' in item)
    ).toBe(false);
  }
);

async function seedCache(db: SqlClient) {
  await ensureFrameworkSchema(db);
  const now = () => new Date(0);
  for (const scope of ['deleted', 'clean', 'dirty']) {
    await touchScopeMeta(
      db,
      { scopeHash: scope, checkpoint: scope, hash: `h-${scope}` },
      now
    );
  }
  await db.run(
    sql`UPDATE sync_engine_scope_meta SET deleted_at = ${now().toISOString()} WHERE scope_hash = 'deleted'`
  );
  const snapshot = {
    value: {},
    sources: ['notes'],
    period: null,
    sourceAsOf: null,
  };
  const hash = hashResultSnapshot(snapshot);
  for (const scope of ['valid', 'corrupt']) {
    const row = resultSnapshotWrite({
      scope,
      queryName: 'total',
      retention: 'essential',
      checkpoint: scope,
      hash: scope === 'valid' ? hash : 'bad',
      result: snapshot,
      validatedAt: now().toISOString(),
    });
    await upsertSnapshot(db, row, now().toISOString());
  }
  return hash;
}

test('mixed sweep preserves order, checks local drift and only reuses intact result snapshots', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    const hash = await seedCache(db);
    const ctx = sweepContext(db);
    ctx.cleanScopes.add('clean');
    const sources = new Map<string, readonly string[]>();
    const verified = new Set<string>();
    const requests = await buildSweepRequests(
      { ...ctx, recordSources: (scope, tables) => sources.set(scope, tables) },
      [
        entity('dirty'),
        result('corrupt'),
        entity('deleted'),
        result('valid'),
        entity('clean'),
      ],
      verified
    );
    expect(
      requests.map(({ name, checkpoint, lastHash }) => [
        name,
        checkpoint,
        lastHash,
      ])
    ).toEqual([
      ['notes', 'dirty', undefined],
      ['total', undefined, undefined],
      ['notes', undefined, undefined],
      ['total', 'valid', hash],
      ['notes', 'clean', 'h-clean'],
    ]);
    expect([...sources]).toEqual([['valid', ['notes']]]);
    expect([...verified]).toEqual(['clean']);
  } finally {
    await db.disconnect();
  }
});

test('a query that changes with its owner sends the stamp it was last given', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    await ensureFrameworkSchema(db);
    const owned = defineQuery({
      hydrates: ['notes'],
      name: 'owned',
      changesWith: 'owner',
      run: async () => ({ notes: [] }),
    });
    const now = () => new Date(0);
    for (const scopeHash of ['stamped', 'unstamped', 'other'])
      await touchScopeMeta(
        db,
        { scopeHash, checkpoint: '1', hash: 'h', stamp: 'first' },
        now
      );
    await saveStamps(db, [{ scope: 'stamped', stamp: 'renewed' }]);
    await touchScopeMeta(
      db,
      { scopeHash: 'unstamped', checkpoint: '2', hash: 'h' },
      now
    );
    const ctx = sweepContext(db);
    const ask = (scope: string) =>
      createSweepEntry({ name: 'owned', params: {} }, scope);
    const requests = await buildSweepRequests(
      { ...ctx, queryRegistry: { notes, owned } },
      [ask('stamped'), ask('unstamped'), ask('never-loaded'), entity('other')]
    );
    expect(requests.map(({ stamp }) => stamp)).toEqual([
      'renewed',
      '',
      undefined,
      undefined,
    ]);
  } finally {
    await db.disconnect();
  }
});
