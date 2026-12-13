import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import {
  CHESS_PUZZLE_RATING_EVENT_LIMIT,
  chessPuzzleRatingEvents,
} from '@libs/game-puzzle-shared-ts/rating-events-query';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { rowsOf } from './query-rows';

const OWNER = 'user_1';
const SEEN_AT = '2024-06-01T00:00:00.000Z';
const TABLES = registerTables(
  uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES])
);

function env(): MutationEnv {
  return {
    actorId: OWNER,
    deviceId: 'device_1',
    accountId: OWNER,
    isAnon: false,
    now: () => new Date(1_700_000_000_000),
    createId: () => 'unused',
  };
}

async function seedCutoff(db: SqlClient): Promise<void> {
  const dated = Array.from(
    { length: CHESS_PUZZLE_RATING_EVENT_LIMIT },
    (_, index) => [`dated-${String(index).padStart(4, '0')}`, OWNER, SEEN_AT]
  );
  await db.run(sql`
    INSERT INTO chess_puzzle_rating_events (id, owner_id, "at")
    VALUES ${bulk(
      [
        ...dated,
        ['missing-at-a', OWNER, null],
        ['missing-at-b', OWNER, null],
      ].map((row) => [row[0], row[1], row[2]])
    )}
  `);
}

test('the capped rating history keeps the same prefix on Postgres and SQLite when a timestamp is missing', async () => {
  const sqlite = SqlClientImplBunSqlite.openMemory();
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
    'rating_event_at_order'
  );
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seedCutoff(sqlite);
    await seedCutoff(postgres);

    const localRows = await chessPuzzleRatingEvents.run(
      { db: { query: rowsOf(sqlite) }, env: env() },
      {}
    );
    const localPrefix = applyHardLimit(
      localRows,
      CHESS_PUZZLE_RATING_EVENT_LIMIT
    );
    const localIds = (localPrefix['chess_puzzle_rating_events'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(localIds).toHaveLength(CHESS_PUZZLE_RATING_EVENT_LIMIT);
    const result = await runQuery(
      {
        db: postgres,
        registry: { [chessPuzzleRatingEvents.name]: chessPuzzleRatingEvents },
        auth: env(),
        nextCheckpoint: () => '1',
      },
      {
        name: chessPuzzleRatingEvents.name,
        params: {},
      }
    );
    expect(result.status).toBe('ok');
    if (result.status !== 'ok' || !('tables' in result)) {
      throw new Error('rating event query did not return entity tables');
    }
    const remoteIds = (result.tables['chess_puzzle_rating_events'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(remoteIds).toEqual(localIds);
    expect(remoteIds[0]).toBe('dated-0000');
    expect(remoteIds.includes('missing-at-a')).toBe(false);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
