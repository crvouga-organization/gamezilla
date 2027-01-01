import { expect, test } from 'bun:test';
import {
  exampleAppSchema,
  RatingAttr,
} from '@platform/matchmaking-harness/attrs';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';

const now = () => 1_800_000_000_000;

test('a changed current ID with an invisible wait is rechecked before joining another pool', async () => {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  try {
    await db.connect();
    const schema = exampleAppSchema();
    const lobby = new MatchmakingImplSql({
      sqlClient: db,
      schema,
      tuning: { now, createId: () => 'id' },
    });
    await lobby.ready();
    await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES ('alice', 'earlier', ${true})`);
    await db.transaction(async (raw) => {
      let published = false;
      const tx = propagateRequestMeta<SqlTx>(raw, {
        async query(statement) {
          const rows = await raw.query(statement);
          // A waiting owner lock can return a newer current_id than the
          // statement snapshot used to join its ticket.
          if (statement.sql.includes('WITH locked_owner')) {
            await raw.run(sql`INSERT INTO matchmaking_waiting (id, owner_id)
              VALUES ('earlier', 'alice')`);
            published = true;
          }
          return rows;
        },
        run: (statement) => raw.run(statement),
      });
      const result = await new SearchCommands(tx, { now, schema }).begin({
        ownerId: 'alice',
        requestId: 'another',
        data: RatingAttr(1100),
        formulas: [{ numeric: [{ path: RatingAttr.key, weight: 1 }] }],
      });
      expect(published).toBe(true);
      expect(result).toEqual({
        outcome: 'already_waiting',
        participantId: 'earlier',
      });
    });
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM matchmaking_waiting`)
    ).toEqual([{ id: 'earlier' }]);
  } finally {
    await db.disconnect();
  }
});
