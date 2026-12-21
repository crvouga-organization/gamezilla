import { expect, test } from 'bun:test';
import { multiplayerSessionQuery } from '@libs/game-matchmaking-shared-ts/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { createEmulatesPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
import { DEFAULT_QUERY_LIMIT } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

const ACTOR = 'user_1';
const CREATED_AT = '2024-06-01T00:00:00.000Z';
const TABLES = registerTables(MULTIPLAYER_TABLES);
const env = {
  actorId: ACTOR,
  deviceId: 'device_1',
  accountId: ACTOR,
  isAnon: false,
  now: () => new Date(CREATED_AT),
};

function readsProfile(query: Sql<unknown>): boolean {
  return query.text.includes('FROM profile');
}

function engineQuery(
  db: SqlClient
): (query: Sql<unknown>) => Promise<QueryRow[]> {
  return (query) =>
    new Promise((resolve) => {
      if (readsProfile(query)) {
        resolve([]);
        return;
      }
      resolve(db.query(sql<QueryRow>`${query}`));
    });
}

async function seedGames(db: SqlClient): Promise<void> {
  const dated = Array.from({ length: DEFAULT_QUERY_LIMIT }, (_, index) => [
    `dated-${String(index).padStart(4, '0')}`,
    CREATED_AT,
  ]);
  const rows = [...dated, ['missing-at-a', null], ['missing-at-b', null]];
  const batchSize = 1000;
  const batchCount = Math.ceil(rows.length / batchSize);
  for (let index = 0; index < batchCount; index++) {
    const start = index * batchSize;
    const batch = rows
      .slice(start, start + batchSize)
      .map(([id, createdAt]) => [id, id, ACTOR, createdAt]);
    await db.run(sql`
      INSERT INTO chess_multiplayer_games (id, match_id, white_id, created_at)
      VALUES ${bulk(batch.map((row) => [row[0], row[1], row[2], row[3]]))}
    `);
  }
}

async function gameIds(db: SqlClient): Promise<readonly string[]> {
  const rows = await multiplayerSessionQuery.run(
    { db: { query: engineQuery(db) }, env },
    {}
  );
  const prefix = applyHardLimit(rows, DEFAULT_QUERY_LIMIT);
  return (prefix['chess_multiplayer_games'] ?? []).map((row) =>
    String(row['id'])
  );
}

test('capped multiplayer games keep the same prefix on Postgres and SQLite when created_at is missing', async () => {
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'multiplayer_game_created_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seedGames(sqlite);
    await seedGames(postgres);

    const localIds = await gameIds(sqlite);
    const remoteIds = await gameIds(postgres);
    expect(localIds).toHaveLength(DEFAULT_QUERY_LIMIT);
    expect(remoteIds[0]).toBe('dated-0000');
    expect(remoteIds).not.toContain('missing-at-a');
    expect(remoteIds).not.toContain('missing-at-b');
    expect(remoteIds).toEqual(localIds);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
