import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PuzzleInteractionDb } from '@product/game-puzzle-client/puzzle-interaction-db';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { uniqueTables } from '@product/permissions-shared/world';

afterEach(() => metrics.disable());

function timedChanges(): { count: number } {
  const timed = { count: 0 };
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: () => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        if (attributes['app.sync.target'] === 'local-write-fast')
          timed.count += 1;
      },
    }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return timed;
}

// regression: puzzle-opening-timed-as-own-change
test('recording that a puzzle opened is not timed as the person’s change', async () => {
  const timed = timedChanges();
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES]))
  );
  let id = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++id).toString(16).padStart(12, '0')}`;
  const recorder = new PuzzleInteractionDb(
    createMutationClient({
      db,
      createId,
      ids: { clientId: 'phone' },
      connectivity: { isOnline: () => true },
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'phone',
        isAnon: false,
        now: () => new Date('2026-12-16T00:00:00.000Z'),
        createId,
      },
    }),
    createId
  );
  const puzzle = {
    ownerId: 'alice',
    puzzleId: 'puzzle-one',
    puzzleRating: 1500,
  };
  const uninstall = installSyncPerformance(() => 0);
  try {
    await recorder.appendRow({ ...puzzle, kind: 'started', solveIdx: 0 });
    expect(timed.count).toBe(0);
    await recorder.appendRow({
      ...puzzle,
      kind: 'moved',
      solveIdx: 1,
      uci: 'e2e4',
      correct: true,
    });
    expect(timed.count).toBe(1);
  } finally {
    uninstall();
    await db.disconnect();
  }
});
