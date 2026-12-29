import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { raw } from '@platform/sql-shared/sql';
import {
  type MergeApplierDeps,
  withMergeSingleFlight,
} from '@platform/sync-engine-client/merge';
import {
  applySweepResponses,
  type SubscriptionSweepContext,
  type SweepEntry,
} from '@platform/sync-engine-client/subscription-runtime-sweep';
import { syncEngineLocalSchema } from '@platform/sync-engine-shared/tables';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

function mergeDepsOver(db: SqlClientImplEmulatesSqlite): MergeApplierDeps {
  return {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: 'device',
    env: {
      actorId: 'alice',
      deviceId: 'device',
      accountId: null,
      isAnon: true,
      now: () => new Date(0),
      createId: () => 'fixture-id',
    },
  };
}

function sweepContextOver(
  db: SqlClientImplEmulatesSqlite,
  confirmed: { count: number },
  onMergeDeps: () => MergeApplierDeps
): SubscriptionSweepContext {
  return {
    db,
    postQueries: async () => {
      throw new Error('No second request belongs to this example');
    },
    getMergeDeps: onMergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => {
      confirmed.count += 1;
    },
    ensureBusWatch: () => {},
    cleanScopes: new Set(),
    isRunning: () => true,
    activity: createScopeActivity(),
    recordSources: () => undefined,
    pinnedScopes: () => new Set(),
    retention: DEFAULT_RETENTION_LIMITS,
  };
}

function exampleSweepEntry(): SweepEntry {
  return {
    spec: { name: 'example', params: {} },
    scope: 'example',
    firstSync: Promise.resolve(),
    resolveFirst: () => {},
    firstDone: false,
    refs: 1,
    generation: 0,
    outdatedFirstAnswers: 0,
    watchers: 0,
    leftUnasked: false,
    stopped: false,
  };
}

async function seedExamplePosition(db: SqlClientImplEmulatesSqlite) {
  await reconcileSqliteSchema(db, syncEngineLocalSchema);
  await db.run(
    raw(
      'CREATE TABLE example_position (id TEXT PRIMARY KEY, n INTEGER NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT)'
    )
  );
  await db.run(
    sql`INSERT INTO example_position (id, n) VALUES (${'position'}, ${31})`
  );
}

function fourthPositionResponse(): QueryResponse {
  return {
    status: 'ok',
    checkpoint: '1',
    hash: 'earlier',
    tables: {
      example_position: [
        {
          id: 'position',
          n: 4,
          created_at: '1970-01-01T00:00:00.000Z',
          updated_at: '1970-01-01T00:00:00.000Z',
          deleted_at: null,
        },
      ],
    },
  };
}

// regression: sync-ack-fence-lost-while-merge-queued
test.each(['merge', 'database'] as const)(
  'an acknowledgement invalidates a response waiting for the %s queue',
  async (gate) => {
    const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
    const release = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const queued = Promise.withResolvers<void>();
    const confirmed = { count: 0 };
    let blocker: Promise<void> | undefined;
    let response: Promise<void> | undefined;
    try {
      await seedExamplePosition(db);
      const deps = mergeDepsOver(db);
      const ctx = sweepContextOver(db, confirmed, () => {
        queued.resolve();
        return deps;
      });
      const entry = exampleSweepEntry();
      const hold = async () => {
        held.resolve();
        await release.promise;
      };
      blocker =
        gate === 'merge'
          ? withMergeSingleFlight(db, hold)
          : db.transaction(hold);
      await held.promise;
      response = applySweepResponses({
        ctx,
        active: [entry],
        gens: new Map([[entry.scope, 0]]),
        responses: [fourthPositionResponse()],
      });
      await queued.promise;
      entry.generation += 1;
      release.resolve();
      await Promise.all([blocker, response]);
      expect(
        await db.query(
          sql<{
            n: number;
          }>`SELECT n FROM example_position WHERE id = ${'position'}`
        )
      ).toEqual([{ n: 31 }]);
      expect(confirmed.count).toBe(0);
      expect(entry.firstDone).toBe(false);
      expect(ctx.cleanScopes.size).toBe(0);
    } finally {
      release.resolve();
      await Promise.allSettled([blocker, response]);
      await db.disconnect();
    }
  }
);
