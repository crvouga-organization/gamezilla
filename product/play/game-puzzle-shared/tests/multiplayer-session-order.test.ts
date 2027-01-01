import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk, type Sql } from '@platform/sql-shared/sql';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  MULTIPLAYER_SESSION_GAMES_LIMIT,
  MULTIPLAYER_SESSION_ROWS_LIMIT,
  multiplayerSessionQuery,
} from '@product/match-projection-shared/multiplayer-session-query';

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
  return async (query) => {
    if (readsProfile(query)) return [];
    return db.query(sql<QueryRow>`${query}`);
  };
}

async function seedGames(db: SqlClient): Promise<void> {
  const dated = Array.from(
    { length: MULTIPLAYER_SESSION_GAMES_LIMIT },
    (_, index) => [`dated-${String(index).padStart(4, '0')}`, CREATED_AT]
  );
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
  const prefix = applyHardLimit(rows, MULTIPLAYER_SESSION_ROWS_LIMIT);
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
    expect(localIds).toHaveLength(MULTIPLAYER_SESSION_GAMES_LIMIT);
    expect(remoteIds[0]).toBe('dated-0000');
    expect(remoteIds).not.toContain('missing-at-a');
    expect(remoteIds).not.toContain('missing-at-b');
    expect(remoteIds).toEqual(localIds);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});

test("from a bookmark a person's matches are looked up by when they began", async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.connect();
    await reconcileSqliteSchema(db, TABLES);
    const steps: string[] = [];
    const query = async (statement: Sql<unknown>) => {
      if (readsProfile(statement)) return [];
      const found = await db.query(
        sql<{ detail: string }>`EXPLAIN QUERY PLAN ${statement}`
      );
      steps.push(...found.map((step) => step.detail));
      return [];
    };
    const bookmark = { mark: CREATED_AT, open: ['a'], changedBehind: false };
    await multiplayerSessionQuery.run({ db: { query }, env, bookmark }, {});
    for (const seat of ['white_id', 'black_id'])
      expect(
        steps.filter((step) => step.includes(`(${seat}=? AND created_at>?)`))
          .length
      ).toBe(4);
    for (const seat of ['red_id', 'blue_id'])
      expect(
        steps.filter((step) => step.includes(`(${seat}=? AND created_at>?)`))
          .length
      ).toBe(2);
    expect(
      steps.filter((step) => step.includes('(owner_id=? AND ended_at>?)'))
        .length
    ).toBe(2);
  } finally {
    await db.disconnect();
  }
});
