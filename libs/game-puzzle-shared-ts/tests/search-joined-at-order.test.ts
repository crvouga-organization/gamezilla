import { expect, test } from 'bun:test';
import { searchRating } from '@libs/game-matchmaking-shared-ts/synthetic-search-rating';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const SEARCHER = 'cedar';
const DATED_RATING = 1500;
const profile = defineTable({
  domain: 'profile',
  name: 'profile',
  columns: { account_kind: 'text' },
});
const matchmakingOwners = defineTable({
  domain: 'matchmaking',
  name: 'matchmaking_owners',
  columns: { current_id: 'text', available: 'boolean' },
});
const matchmakingWaiting = defineTable({
  domain: 'matchmaking',
  name: 'matchmaking_waiting',
  columns: {
    owner_id: 'text',
    joined_at: 'integer',
    data: 'json',
    partition_signature: 'text',
  },
});
const TABLES = registerTables([profile, matchmakingOwners, matchmakingWaiting]);

async function seed(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO profile (id, account_kind)
    VALUES (${SEARCHER}, ${'synthetic'}), (${'undated'}, ${null}), (${'dated'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${'undated'}, ${'w-undated'}, ${true}), (${'dated'}, ${'w-dated'}, ${true})
  `);
  await db.run(sql`
    INSERT INTO matchmaking_waiting (id, owner_id, joined_at, data, partition_signature)
    VALUES
      (${'w-undated'}, ${'undated'}, ${null}, ${JSON.stringify({ 'player/rating': 1000 })}, ${'pool'}),
      (${'w-dated'}, ${'dated'}, ${5}, ${JSON.stringify({ 'player/rating': DATED_RATING })}, ${'pool'})
  `);
}

async function rating(db: SqlClient): Promise<number> {
  return searchRating(db, {
    ownerId: SEARCHER,
    ownRating: 1675,
    poolSignature: 'pool',
  });
}

test('a missing join time is not the longest wait on either engine', async () => {
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
    'search_joined_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    expect(await rating(sqlite)).toBe(DATED_RATING);
    expect(await rating(postgres)).toBe(DATED_RATING);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
