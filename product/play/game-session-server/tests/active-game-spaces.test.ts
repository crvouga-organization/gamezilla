import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  createRequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { forgetReads } from '@platform/sync-engine-shared/define-mutation';
import { readActiveGameSpaces } from '@product/game-matchmaking-shared/multiplayer-space-access';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

test('match checks share space membership only for the same person in one save', async () => {
  const db = await openConformanceDb([...SPACES_TABLES]);
  let reads = 0;
  const source = {
    query: <T extends Record<string, unknown>>(statement: Sql<T>) => {
      reads += 1;
      return db.query(statement);
    },
  };
  const tx = attachRequestReadScope({ ...source }, createRequestReadScope());
  try {
    await db.run(sql`INSERT INTO spaces (id,host_id,host_member_id)
      VALUES ('a','sam','sam'),('b','lee','lee'),('c','sam','sam')`);
    await db.run(
      sql`UPDATE spaces SET ended_at='2026-12-01T12:00:00.000Z' WHERE id='c'`
    );
    await db.run(sql`INSERT INTO spaces_users (id,space_id,user_id,joined,created_at)
      VALUES ('member','b','sam',1,'2026-12-01T12:00:00.000Z')`);
    const both = await Promise.all([
      readActiveGameSpaces(tx, 'sam'),
      readActiveGameSpaces(tx, 'sam'),
    ]);
    expect(both).toEqual([
      [{ id: 'a' }, { id: 'b' }],
      [{ id: 'a' }, { id: 'b' }],
    ]);
    expect(reads).toBe(1);
    expect(await readActiveGameSpaces(tx, 'lee')).toEqual([{ id: 'b' }]);
    expect(reads).toBe(2);
    await db.run(
      sql`UPDATE spaces_users SET deleted_at='2026-12-01T12:30:00.000Z' WHERE id='member'`
    );
    forgetReads(tx);
    expect(await readActiveGameSpaces(tx, 'sam')).toEqual([{ id: 'a' }]);
    expect(reads).toBe(3);
    const next = attachRequestReadScope(
      { ...source },
      createRequestReadScope()
    );
    await db.run(
      sql`UPDATE spaces SET stopped_at='2026-12-01T13:00:00.000Z' WHERE id='a'`
    );
    expect(await readActiveGameSpaces(next, 'sam')).toEqual([]);
    expect(reads).toBe(4);
  } finally {
    await db.disconnect();
  }
});
