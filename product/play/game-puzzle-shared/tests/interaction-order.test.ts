import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  PUZZLE_FEED_INTERACTION_LIMIT,
  puzzleFeedInteractionsQuery,
} from '@product/game-puzzle-shared/interactions-query';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { uniqueTables } from '@product/permissions-shared/world';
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
    { length: PUZZLE_FEED_INTERACTION_LIMIT },
    (_, index) => [`dated-${String(index).padStart(4, '0')}`, OWNER, SEEN_AT]
  );
  await db.run(sql`
    INSERT INTO chess_puzzle_interactions (id, owner_id, "at")
    VALUES ${bulk(
      [
        ...dated,
        ['missing-at-a', OWNER, null],
        ['missing-at-b', OWNER, null],
      ].map((row) => [row[0], row[1], row[2]])
    )}
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_interactions (id, owner_id, "at", activity_order)
    VALUES
      ('older-backfill', ${OWNER}, ${'2023-01-01T00:00:00.000Z'}, 0),
      ('a-first', ${OWNER}, ${SEEN_AT}, 1),
      ('z-last', ${OWNER}, ${SEEN_AT}, 2)
  `);
}

test('Postgres and SQLite cap history by sequence, then time for zero or missing sequences, with undated rows last', async () => {
  const sqlite = SqlClientImplBunSqlite.openMemory();
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'interaction_at_order'
  );
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seedCutoff(sqlite);
    await seedCutoff(postgres);

    const localRows = await puzzleFeedInteractionsQuery.run(
      { db: { query: rowsOf(sqlite) }, env: env() },
      {}
    );
    const localPrefix = applyHardLimit(
      localRows,
      PUZZLE_FEED_INTERACTION_LIMIT
    );
    const localIds = (localPrefix['chess_puzzle_interactions'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(localIds).toHaveLength(PUZZLE_FEED_INTERACTION_LIMIT);
    const result = await runQuery(
      {
        db: postgres,
        registry: {
          [puzzleFeedInteractionsQuery.name]: puzzleFeedInteractionsQuery,
        },
        auth: env(),
        nextCheckpoint: () => '1',
      },
      {
        name: puzzleFeedInteractionsQuery.name,
        params: {},
      }
    );
    expect(result.status).toBe('ok');
    if (result.status !== 'ok' || !('tables' in result)) {
      throw new Error('interaction query did not return entity tables');
    }
    const remoteIds = (result.tables['chess_puzzle_interactions'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(remoteIds).toEqual(localIds);
    expect(remoteIds.slice(0, 3)).toEqual(['z-last', 'a-first', 'dated-0000']);
    expect(remoteIds.includes('older-backfill')).toBe(false);
    expect(remoteIds.includes('missing-at-a')).toBe(false);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
