import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { liveHostedSpacesCountSql } from '@product/spaces-shared/hosted-spaces-sql';
import { readLiveHostedSpaces } from '@product/spaces-shared/reconcile-hosted-limit';

async function openHostedSpaces(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(sql`
    CREATE TABLE spaces (
      id TEXT PRIMARY KEY,
      host_id TEXT,
      host_member_id TEXT,
      host_account_id TEXT,
      created_at TEXT,
      stopped_at TEXT,
      ended_at TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(
    sql`CREATE INDEX ix_spaces_host_member_id ON spaces (host_member_id)`
  );
  await db.run(
    sql`CREATE INDEX ix_spaces_host_account_id ON spaces (host_account_id)`
  );
  for (let i = 0; i < 40; i++) {
    await db.run(sql`
      INSERT INTO spaces (id, host_id, host_member_id, host_account_id, created_at, stopped_at, ended_at, deleted_at)
      VALUES (
        ${`space-${String(i)}`},
        ${`device-${String(i)}`},
        ${`member-${String(i % 8)}`},
        ${`account-${String(i % 8)}`},
        ${'2026-01-01T00:00:00.000Z'},
        ${null},
        ${null},
        ${null}
      )
    `);
  }
  return db;
}

async function hostedPlan(db: SqlClient): Promise<string> {
  const rows = await db.query(sql<{ detail: string }>`
    EXPLAIN QUERY PLAN
    SELECT spaces.id, spaces.created_at
    FROM spaces
    WHERE spaces.stopped_at IS NULL
      AND spaces.ended_at IS NULL
      AND spaces.deleted_at IS NULL
      AND spaces.host_member_id = ${'member-0'}
      AND spaces.id <> ${'space-0'}
    UNION
    SELECT spaces.id, spaces.created_at
    FROM spaces
    WHERE spaces.stopped_at IS NULL
      AND spaces.ended_at IS NULL
      AND spaces.deleted_at IS NULL
      AND spaces.host_account_id = ${'member-0'}
      AND spaces.id <> ${'space-0'}
  `);
  return rows.map((row) => row.detail).join(' | ');
}

test('live hosted spaces are found by host indexes instead of scanning every space', async () => {
  const db = await openHostedSpaces();
  try {
    const listed = await readLiveHostedSpaces(db, {
      spaceId: 'space-0',
      memberId: 'member-0',
    });
    expect(listed.map((row) => row.id).sort()).toEqual([
      'space-16',
      'space-24',
      'space-32',
      'space-8',
    ]);
    const count = await db.query(
      liveHostedSpacesCountSql({ memberId: 'member-0', exceptSpaceId: null })
    );
    expect(Number(count[0]?.hosted)).toBe(5);
    const plan = await hostedPlan(db);
    expect(plan).toMatch(/SEARCH spaces USING INDEX/);
    expect(plan).not.toContain('SCAN spaces');
  } finally {
    await db.disconnect();
  }
});
