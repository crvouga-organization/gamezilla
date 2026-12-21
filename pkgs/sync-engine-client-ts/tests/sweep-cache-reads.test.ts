import { expect, test } from 'bun:test';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import { touchScopeMeta } from '@pkgs/sync-engine-client-ts/merge';
import { createSweepEntry } from '@pkgs/sync-engine-client-ts/subscription-pending';
import {
  buildSweepRequests,
  type SubscriptionSweepContext,
} from '@pkgs/sync-engine-client-ts/subscription-runtime-sweep';
import { hashResultSnapshot } from '@pkgs/sync-engine-shared-ts/canonical';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { emptyObjectSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import {
  resultSnapshotWrite,
  upsertSnapshot,
} from '@pkgs/sync-engine-snapshots-client-ts/query-snapshots';
import { DEFAULT_RETENTION_LIMITS } from '@pkgs/sync-engine-snapshots-client-ts/result-retention';
import { createScopeActivity } from '@pkgs/sync-engine-snapshots-client-ts/scope-activity';
import { mergeDepsDouble, unexpectedCall } from './engine-doubles';
import { fakeSqlClient } from './fake-sql-client';

const notes = defineQuery({
  name: 'notes',
  run: () => Promise.resolve({ notes: [] }),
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
      query: (statement) =>
        new Promise((resolve) => {
          sizes.push(statement.values.length);
          resolve([]);
        }),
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
