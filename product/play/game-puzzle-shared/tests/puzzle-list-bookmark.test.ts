import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk, type Sql } from '@platform/sql-shared/sql';
import { changesBehindReader } from '@platform/sync-engine-server/bookmarked-query';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { NO_BOOKMARK_YET } from '@platform/sync-engine-shared/bookmark';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { topicMapCtxFromEnv } from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  PUZZLE_FEED_INTERACTION_LIMIT,
  puzzleFeedInteractionsQuery,
} from '@product/game-puzzle-shared/interactions-query';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { PUZZLE_TOPIC_MAP } from '@product/game-puzzle-shared/puzzle-topic-map';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { PUZZLE_SCORE_PERMILLE } from '@product/game-puzzle-shared/rating';
import {
  PUZZLE_FEED_RATING_EVENT_LIMIT,
  PUZZLE_RATING_BOOKMARK_OVERLAP_MS,
  puzzleFeedRatingEventsQuery,
} from '@product/game-puzzle-shared/rating-events-query';
import { uniqueTables } from '@product/permissions-shared/world';
import {
  env,
  OWNER,
  seedCatalogue,
  seedPlayerMoves,
} from './rating-attempt-fixture';

const NOW_MS = Date.UTC(2027, 0, 2, 12, 0, 0);
const MINUTE_MS = 60_000;
const TABLES = registerTables(
  uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES, syncEngineTopicSeq])
);

const iso = (ms: number) => new Date(ms).toISOString();

async function openBookmarkDb() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(db, TABLES);
  return Object.assign(db, { [Symbol.asyncDispose]: () => db.disconnect() });
}

async function askList(
  db: SqlClient,
  query:
    | typeof puzzleFeedInteractionsQuery
    | typeof puzzleFeedRatingEventsQuery,
  bookmark = NO_BOOKMARK_YET,
  nowMs = NOW_MS
) {
  const answer = await runQuery(
    {
      db,
      registry: { [query.name]: query },
      auth: { ...env(nowMs), now: () => new Date(nowMs) },
      nextCheckpoint: () => '1',
      changesBehindBookmarks: changesBehindReader(db, OWNER),
    },
    { name: query.name, params: {}, bookmark }
  );
  if (answer.status !== 'ok' || !('tables' in answer)) {
    throw new Error(`${query.name} failed: ${answer.status}`);
  }
  const [rows = []] = Object.values(answer.tables);
  return {
    bookmark: answer.bookmark,
    ids: rows.map((row) => String(row['id'])),
  };
}

describe('chessPuzzleInteractions bookmark', () => {
  test('emits max activity_order, omits when zero or at limit, and filters incrementally via index', async () => {
    await using db = await openBookmarkDb();
    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, "at", activity_order)
      VALUES
        ('zero-order', ${OWNER}, 'p0', ${iso(NOW_MS - 30 * MINUTE_MS)}, 0)
    `);
    expect(
      (await askList(db, puzzleFeedInteractionsQuery)).bookmark
    ).toBeUndefined();

    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, "at", activity_order)
      VALUES
        ('old-1', ${OWNER}, 'p1', ${iso(NOW_MS - 20 * MINUTE_MS)}, 1),
        ('at-2', ${OWNER}, 'p2', ${iso(NOW_MS - 10 * MINUTE_MS)}, 2)
    `);
    const full = await askList(db, puzzleFeedInteractionsQuery);
    expect(full.bookmark).toBe('0@2');

    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, "at", activity_order)
      VALUES
        ('tie-2', ${OWNER}, 'p3', ${iso(NOW_MS - 9 * MINUTE_MS)}, 2),
        ('offline-old-at', ${OWNER}, 'p4', ${iso(NOW_MS - 600 * MINUTE_MS)}, 3)
    `);
    const inc = await askList(db, puzzleFeedInteractionsQuery, '0@2');
    expect(inc.bookmark).toBe('0@3');
    expect(inc.ids.sort()).toEqual(['at-2', 'offline-old-at', 'tie-2']);

    const fullAgain = await askList(db, puzzleFeedInteractionsQuery, '1@2');
    expect(fullAgain.ids.sort()).toEqual([
      'at-2',
      'offline-old-at',
      'old-1',
      'tie-2',
      'zero-order',
    ]);

    const plans: string[] = [];
    const explainDb = {
      query: async (statement: Sql<unknown>) => {
        const rows = await db.query(
          sql<{ detail: string }>`EXPLAIN QUERY PLAN ${statement}`
        );
        plans.push(...rows.map((row) => row.detail));
        return [];
      },
    };
    await puzzleFeedInteractionsQuery.run(
      {
        db: explainDb,
        env: env(NOW_MS),
        bookmark: { mark: '2', open: [], changedBehind: false },
      },
      {}
    );
    const detail = plans.join(' | ');
    expect(detail).toMatch(/SEARCH chess_puzzle_interactions USING INDEX/);
    expect(detail).not.toContain('SCAN chess_puzzle_interactions');

    await db.run(sql`
      INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, "at", activity_order)
      VALUES ${bulk(
        Array.from({ length: PUZZLE_FEED_INTERACTION_LIMIT }, (_, i) => i).map((i) => [
          `cap-${String(i)}`,
          OWNER,
          `pc-${String(i)}`,
          iso(NOW_MS - i),
          10 + i,
        ])
      )}
    `);
    expect(
      (await askList(db, puzzleFeedInteractionsQuery)).bookmark
    ).toBeUndefined();
  });

  test('marks deleted or erased interaction rows behind bookmarks', () => {
    const reaches =
      PUZZLE_TOPIC_MAP.chess_puzzle_interactions.reachesBehindBookmarks;
    expect(reaches({ owner_id: OWNER, deleted_at: null })).toBe(false);
    expect(reaches({ owner_id: OWNER, deleted_at: iso(NOW_MS) })).toBe(true);
    expect(reaches({ owner_id: null, deleted_at: null })).toBe(true);
  });
});

describe('chessPuzzleRatingEvents bookmark', () => {
  test('caps mark at min(latest, nowMs) - 11m, handles fast clocks, omits on null or limit, and rereads on behind change', async () => {
    await using db = await openBookmarkDb();
    await db.run(sql`
      INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, "at")
      VALUES
        ('old-ev', ${OWNER}, 'p1', ${iso(NOW_MS - 30 * MINUTE_MS)}),
        ('fast-clock', ${OWNER}, 'p2', ${iso(NOW_MS + 5 * MINUTE_MS)})
    `);
    const full = await askList(db, puzzleFeedRatingEventsQuery);
    const expectedMark = iso(NOW_MS - 11 * MINUTE_MS);
    expect(full.bookmark).toBe(`0@${expectedMark}`);

    await db.run(sql`
      INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, "at")
      VALUES ('accurate-next', ${OWNER}, 'p3', ${iso(NOW_MS + MINUTE_MS)})
    `);
    const inc = await askList(
      db,
      puzzleFeedRatingEventsQuery,
      full.bookmark,
      NOW_MS + 2 * MINUTE_MS
    );
    expect(inc.ids.sort()).toEqual(['accurate-next', 'fast-clock']);

    const behind = await askList(
      db,
      puzzleFeedRatingEventsQuery,
      `1@${expectedMark}`
    );
    expect(behind.ids.sort()).toEqual([
      'accurate-next',
      'fast-clock',
      'old-ev',
    ]);

    await db.run(sql`
      INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, "at")
      VALUES ('null-at', ${OWNER}, 'p4', ${null})
    `);
    expect(
      (await askList(db, puzzleFeedRatingEventsQuery)).bookmark
    ).toBeUndefined();

    await db.run(
      sql`DELETE FROM chess_puzzle_rating_events WHERE chess_puzzle_rating_events.id = 'null-at'`
    );
    await db.run(sql`
      INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, "at")
      VALUES ${bulk(
        Array.from({ length: PUZZLE_FEED_RATING_EVENT_LIMIT }, (_, i) => i).map((i) => [
          `cap-${String(i)}`,
          OWNER,
          `pc-${String(i)}`,
          iso(NOW_MS - i),
        ])
      )}
    `);
    expect(
      (await askList(db, puzzleFeedRatingEventsQuery)).bookmark
    ).toBeUndefined();
  });

  test('marks deleted, erased, missing-at, and stale offline rating events behind bookmarks', () => {
    const reaches =
      PUZZLE_TOPIC_MAP.chess_puzzle_rating_events.reachesBehindBookmarks;
    const cases: readonly [Record<string, unknown>, boolean][] = [
      [{ owner_id: OWNER, deleted_at: null, at: iso(NOW_MS) }, false],
      [
        { owner_id: OWNER, deleted_at: null, at: iso(NOW_MS - 5 * MINUTE_MS) },
        false,
      ],
      [
        {
          owner_id: OWNER,
          deleted_at: null,
          at: iso(NOW_MS - PUZZLE_RATING_BOOKMARK_OVERLAP_MS - 1),
        },
        true,
      ],
      [{ owner_id: OWNER, deleted_at: null, at: null }, true],
      [{ owner_id: OWNER, deleted_at: null, at: 'invalid' }, true],
      [{ owner_id: OWNER, deleted_at: iso(NOW_MS), at: iso(NOW_MS) }, true],
      [{ owner_id: null, deleted_at: null, at: iso(NOW_MS) }, true],
    ];
    for (const [row, expected] of cases) {
      expect(reaches(row, { nowMs: NOW_MS })).toBe(expected);
    }
  });
});

test('batched puzzle rating emits complete row images for interactions, rating events, and profile', async () => {
  await using db = await openBookmarkDb();
  await seedCatalogue(db, 'p1', 1500);
  await seedCatalogue(db, 'p2', 1520);
  await seedPlayerMoves(db, 'p1');
  await seedPlayerMoves(db, 'p2');
  const firstEnv = env(NOW_MS);
  await ratePuzzleAttemptMutation.run(
    { tx: db, env: firstEnv },
    {
      attemptKey: 'seed-1',
      solveIdx: 3,
      ownerId: OWNER,
      puzzleId: 'p1',
      puzzleRating: 1500,
      puzzleRatingDeviation: 80,
      outcome: 'abandoned',
      scorePermille: PUZZLE_SCORE_PERMILLE.loss,
    }
  );
  await seedCatalogue(db, 'p3', 1540);
  await seedPlayerMoves(db, 'p3');

  const batchEnv = {
    ...env(NOW_MS + 10_000),
    serverNow: () => new Date(NOW_MS + 10_000),
  };
  const capture = await db.transaction(async (tx) => {
    const wrapped = wrapMutationDb(tx, batchEnv);
    await ratePuzzleAttemptMutation.run(
      { tx: wrapped.tx, env: batchEnv },
      {
        attemptKey: 'batch-3',
        solveIdx: 3,
        ownerId: OWNER,
        puzzleId: 'p3',
        puzzleRating: 1540,
        puzzleRatingDeviation: 80,
        outcome: 'solved',
        scorePermille: PUZZLE_SCORE_PERMILLE.win,
        earlier: [
          {
            attemptKey: 'batch-2',
            solveIdx: 3,
            puzzleId: 'p2',
            puzzleRating: 1520,
            puzzleRatingDeviation: 80,
            outcome: 'solved',
            scorePermille: PUZZLE_SCORE_PERMILLE.win,
          },
        ],
      }
    );
    return wrapped.getCapture();
  });

  const push = await prepareMutationPush({
    db,
    auth: topicMapCtxFromEnv(batchEnv),
    captures: [capture],
    topicMap: PUZZLE_TOPIC_MAP,
    rowImageFanout: true,
    now: () => NOW_MS + 10_000,
  });
  const rows = push.rowsByTopic?.get(`user:${OWNER}`);
  expect(rows).toBeDefined();
  expect(Object.keys(rows ?? {}).sort()).toEqual([
    'chess_puzzle_interactions',
    'chess_puzzle_profiles',
    'chess_puzzle_rating_events',
  ]);
  expect(rows?.['chess_puzzle_profiles']).toHaveLength(1);
  expect(rows?.['chess_puzzle_rating_events']).toHaveLength(2);
  expect(rows?.['chess_puzzle_interactions']).toHaveLength(2);
});
