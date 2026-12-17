import { afterEach, expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { PuzzleInteractionDb } from '@libs/game-puzzle-client-ts/puzzle-interaction-db';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createMutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';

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
