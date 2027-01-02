import { expect, test } from 'bun:test';
import {
  exampleAppSchema,
  RatingAttr,
} from '@platform/matchmaking-harness/attrs';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import {
  deleteEarlierSearches,
  readEarlierSearchIds,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import { formMatches } from '@platform/matchmaking-sql-shared/match-pass';
import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';

const now = () => 1_800_000_000_000;

function recordingTx(raw: SqlTx) {
  const statements: string[] = [];
  const tx = propagateRequestMeta<SqlTx>(raw, {
    query: (statement) => {
      statements.push(statement.sql.replace(/\s+/g, ' ').trim());
      return raw.query(statement);
    },
    run: (statement) => {
      statements.push(statement.sql.replace(/\s+/g, ' ').trim());
      return raw.run(statement);
    },
  });
  return { tx, statements };
}

test('SearchCommands.begin locks partition before owner in one Postgres CTE and defers writes', async () => {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 11 });
  try {
    await db.connect();
    const schema = exampleAppSchema();
    const lobby = new MatchmakingImplSql({
      sqlClient: db,
      schema,
      tuning: { now, createId: () => 'id-1' },
    });
    await lobby.ready();
    await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES ('alice', NULL, ${true})`);
    await db.transaction(async (raw) => {
      const { tx, statements } = recordingTx(raw);
      let deferred: readonly Promise<unknown>[] = [];
      const result = await new SearchCommands(tx, { now, schema }).begin(
        {
          ownerId: 'alice',
          requestId: 'req-1',
          data: RatingAttr(1200),
          formulas: [{ numeric: [{ path: RatingAttr.key, weight: 1 }] }],
        },
        {
          deferWrites: (writes) => {
            deferred = writes;
          },
        }
      );
      expect(result.outcome).toBe('started');
      expect(deferred.length).toBeGreaterThan(0);
      await Promise.all(deferred);
      const lockStmts = statements.filter((s) => s.includes('FOR UPDATE'));
      expect(lockStmts).toHaveLength(1);
      const lockSql = lockStmts[0] ?? '';
      expect(lockSql.indexOf('matchmaking_active_partitions')).toBeLessThan(
        lockSql.indexOf('matchmaking_owners')
      );
    });
  } finally {
    await db.disconnect();
  }
});

test('formMatches folds partition lock, waiting rows, and restrictions into one Postgres CTE', async () => {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 12 });
  try {
    await db.connect();
    const schema = exampleAppSchema();
    const lobby = new MatchmakingImplSql({
      sqlClient: db,
      schema,
      tuning: { now, createId: () => 'id-2' },
    });
    await lobby.ready();
    await lobby.join({
      ownerId: 'alice',
      requestId: 'r-a',
      data: RatingAttr(1200),
      formulas: [{ numeric: [{ tag: RatingAttr, weight: 1 }] }],
    });
    await lobby.join({
      ownerId: 'bob',
      requestId: 'r-b',
      data: RatingAttr(1210),
      formulas: [{ numeric: [{ tag: RatingAttr, weight: 1 }] }],
    });
    const [firstWait] = await db.query(sql<{ partition_signature: string }>`
      SELECT partition_signature FROM matchmaking_waiting LIMIT 1`);
    const partitionSignature = firstWait?.partition_signature ?? '';
    const formed: string[] = [];
    await db.transaction(async (raw) => {
      const { tx, statements } = recordingTx(raw);
      await formMatches(tx, {
        partitionSignature,
        groupSize: 2,
        maxPairsPerPass: 8,
        radius: {
          initial: 50,
          growthPerSecond: 10,
          max: 500,
          fallbackRadius: 200,
        },
        nowMs: now(),
        createId: () => 'match-1',
        restrictionScanQuery: sql<{ owner_a: string; owner_b: string }>`
          SELECT owner_a, owner_b FROM matchmaking_restrictions WHERE restricted IS TRUE AND deleted_at IS NULL`,
        onFormed: async (_tx, formation) => {
          formed.push(formation.matchId);
          expect(
            formation.participants.every((p) => (p.formulas?.length ?? 0) > 0)
          ).toBe(true);
        },
      });
      const lockStmts = statements.filter((s) =>
        s.includes('WITH locked_partition AS MATERIALIZED')
      );
      expect(lockStmts).toHaveLength(1);
    });
    expect(formed).toEqual(['match-1']);
  } finally {
    await db.disconnect();
  }
});

test('readEarlierSearchIds and deleteEarlierSearches prune ended non-current waits', async () => {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 13 });
  try {
    await db.connect();
    const schema = exampleAppSchema();
    const lobby = new MatchmakingImplSql({
      sqlClient: db,
      schema,
      tuning: { now, createId: () => 'id-3' },
    });
    await lobby.ready();
    await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES ('alice', 'cur-wait', ${true})`);
    await db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, deleted_at)
      VALUES ('old-wait', 'alice', '2026-01-01T00:00:00.000Z'), ('cur-wait', 'alice', NULL)`);
    const ids = await readEarlierSearchIds(db, 'alice');
    expect(ids).toEqual(['old-wait']);
    await deleteEarlierSearches(db, {
      ownerId: 'alice',
      nowMs: now(),
      ids,
    });
    const remaining = await db.query(
      sql<{ id: string }>`SELECT id FROM matchmaking_waiting ORDER BY id`
    );
    expect(remaining).toEqual([{ id: 'cur-wait' }]);
  } finally {
    await db.disconnect();
  }
});
