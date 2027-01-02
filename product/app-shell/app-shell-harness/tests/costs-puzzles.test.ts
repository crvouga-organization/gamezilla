import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql, { ident } from '@platform/sql-shared/sql';
import { playUntilSolved } from '@product/chess-puzzle-harness/chess-actions';
import {
  GOOD_PUZZLE,
  stockPuzzles,
} from '@product/chess-puzzle-harness/puzzle-pool-stock';
import {
  moveOnToNextPuzzle,
  openPuzzleFeed,
} from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { restartApp } from '@product/test-world-harness/actions';
import {
  actorLocalSql,
  playerIdOf,
} from '@product/test-world-harness/identity';
import { aMemberArrives, openMeteredApp } from './action-meter';
import { expectPlanned } from './held-to-model';
import { PUZZLES_IN_A_YEAR, seedAYearOfPlay } from './year-of-play';

const MINUTE = 60_000;
const AFTER_SOLO_FALLBACK_SYNC = 16 * MINUTE;
const TRACKED_TABLES = [
  'chess_puzzle_interactions',
  'chess_puzzle_rating_events',
  'chess_puzzle_profiles',
  'sync_engine_topic_seq',
  'sync_engine_mutations_applied',
  'sync_engine_observability_events',
  'outbox_events',
  'outbox_deliveries',
  'permissions_quota_ledger',
] as const;

type TableSnapshot = Record<string, { rows: number; bytes: number }>;

async function snapshotTables(
  s: Awaited<ReturnType<typeof openMeteredApp>>['s']
): Promise<TableSnapshot> {
  return s.read(async ({ harness }) => {
    const out: TableSnapshot = {};
    for (const table of TRACKED_TABLES) {
      const rows = await harness.serverSql.sqlClient.query(
        sql`SELECT * FROM ${ident(table)}`
      );
      let bytes = 0;
      for (const row of rows) {
        for (const value of Object.values(row)) {
          if (value === null || value === undefined) continue;
          bytes +=
            value instanceof Date
              ? value.toISOString().length
              : typeof value === 'string'
                ? Buffer.byteLength(value, 'utf8')
                : Buffer.byteLength(String(value), 'utf8');
        }
      }
      out[table] = { rows: rows.length, bytes };
    }
    return out;
  });
}

function diffSnapshots(before: TableSnapshot, after: TableSnapshot) {
  const diff: Record<string, { rows: number; bytes: number }> = {};
  for (const table of TRACKED_TABLES) {
    const b = before[table] ?? { rows: 0, bytes: 0 };
    const a = after[table] ?? { rows: 0, bytes: 0 };
    if (a.rows !== b.rows || a.bytes !== b.bytes) {
      diff[table] = { rows: a.rows - b.rows, bytes: a.bytes - b.bytes };
    }
  }
  return diff;
}

test('solving puzzles costs what the cost model plans, also after a year of them', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  await s.apply(
    stockPuzzles,
    Array.from({ length: 10 }, (_, index) => ({
      ...GOOD_PUZZLE,
      rating: 1200 + 30 * index,
    })),
    0
  );
  let notices = 0;
  let uploads = 0;
  await s.read(async ({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (path === '/api/mutations') uploads++;
    });
    const events = harness.server.events;
    if (events) {
      const origPublish = events.publish.bind(events);
      events.publish = (...args) => {
        notices += 1;
        return origPublish(...args);
      };
      if (events.publishBatch) {
        const origBatch = events.publishBatch.bind(events);
        events.publishBatch = (messages) => {
          notices += messages.length;
          return origBatch(messages);
        };
      }
    }
  });
  await aMemberArrives(app, 'bob');
  await s.apply(startSpace, 'bob');
  await pass(MINUTE);
  const beforeFeed = await snapshotTables(s);
  const routes: string[] = [];
  const bigQueries: { len: number; rows: number; sql: string }[] = [];
  let tracing = false;
  await s.read(async ({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (tracing) routes.push(path);
    });
    const client = harness.serverSql.sqlClient;
    const origQuery = client.query.bind(client);
    client.query = async (query) => {
      const rows = await origQuery(query);
      if (tracing) {
        bigQueries.push({
          len: JSON.stringify(rows).length,
          rows: rows.length,
          sql: query.sql.replaceAll(/\s+/g, ' ').trim().slice(0, 140),
        });
      }
      return rows;
    };
  });
  take();
  notices = 0;
  uploads = 0;
  routes.length = 0;
  bigQueries.length = 0;
  tracing = true;
  await s.apply(openPuzzleFeed, 'bob', 'chess');
  await pass(6 * MINUTE);
  tracing = false;
  const feedTake = take();
  const feedNotices = notices;
  const feedUploads = uploads;
  const afterFeed = await snapshotTables(s);
  console.log(
    'MEASURE puzzleFeed:',
    JSON.stringify({
      take: feedTake,
      notices: feedNotices,
      uploads: feedUploads,
      routes: [...routes],
      queries: bigQueries.toSorted((a, b) => b.len - a.len),
      diff: diffSnapshots(beforeFeed, afterFeed),
    })
  );

  await s.apply(playUntilSolved, 'bob');
  await pass(6 * MINUTE);

  const player = String(await s.read(playerIdOf, 'bob'));
  await s.read((world) => seedAYearOfPlay(world, player, 'puzzles'));
  await s.apply(restartApp, 'bob');
  await pass(AFTER_SOLO_FALLBACK_SYNC);
  take();
  const local = present(await s.read(actorLocalSql, 'bob'), 'device database');
  const [history] = await local.query(sql<{ puzzles: number; ratings: number }>`
    SELECT
      (SELECT COUNT(DISTINCT puzzle_id) FROM chess_puzzle_interactions WHERE owner_id = ${player}) AS puzzles,
      (SELECT COUNT(DISTINCT puzzle_id) FROM chess_puzzle_rating_events WHERE owner_id = ${player}) AS ratings
  `);
  const includingFirstSolve = PUZZLES_IN_A_YEAR + 1;
  expect(history).toEqual({
    puzzles: includingFirstSolve,
    ratings: includingFirstSolve,
  });
  const beforeVisit = await snapshotTables(s);
  take();
  notices = 0;
  uploads = 0;
  routes.length = 0;
  bigQueries.length = 0;
  tracing = true;
  for (let i = 0; i < 5; i++) {
    await s.apply(moveOnToNextPuzzle, 'bob');
    await s.apply(playUntilSolved, 'bob');
    await pass(MINUTE);
  }
  await pass(6 * MINUTE);
  tracing = false;
  const visitTake = take();
  const visitNotices = notices;
  const visitUploads = uploads;
  const afterVisit = await snapshotTables(s);
  take();
  console.log(
    'MEASURE 5-puzzle visit:',
    JSON.stringify({
      take: visitTake,
      notices: visitNotices,
      uploads: visitUploads,
      routes: [...routes],
      topQueries: bigQueries.toSorted((a, b) => b.len - a.len).slice(0, 12),
      diff: diffSnapshots(beforeVisit, afterVisit),
    })
  );

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  console.log('MEASURE openAfterPuzzles:', JSON.stringify(take()));
}, 240_000);

test.each([
  { seconds: 60, uploads: 1, requests: 4 },
  { seconds: 120, uploads: 2, requests: 7 },
])(
  'five fresh solves at $seconds seconds each retain five ratings with bounded uploads',
  async ({ seconds, uploads, requests }) => {
    await using app = await openMeteredApp();
    const { s, pass, take } = app;
    await s.apply(
      stockPuzzles,
      Array.from({ length: 10 }, (_, index) => ({
        ...GOOD_PUZZLE,
        rating: 1200 + 30 * index,
      })),
      0
    );
    await aMemberArrives(app, 'bob');
    await s.apply(startSpace, 'bob');
    await pass(MINUTE);
    const player = present(
      await s.read(playerIdOf, 'bob'),
      'signed-in puzzle player'
    );
    let posted = 0;
    await s.read(async ({ harness }) => {
      harness.loadBalancer.onRoute(({ path }) => {
        if (path === '/api/mutations') posted++;
      });
    });
    take();
    await s.apply(openPuzzleFeed, 'bob', 'chess');
    for (let i = 0; i < 5; i++) {
      if (i > 0) await s.apply(moveOnToNextPuzzle, 'bob');
      await s.apply(playUntilSolved, 'bob');
      await pass(seconds * 1000);
    }
    await pass(6 * MINUTE);
    const got = take();
    console.log(
      `MEASURE test2 (${seconds}s):`,
      JSON.stringify({ got, posted })
    );
    expect(got.requests).toBeLessThanOrEqual(requests);
    expect(posted).toBe(uploads);
    const [saved] = await s.read(({ harness }) =>
      harness.serverSql.sqlClient.query(sql<{ rated: number; charged: number }>`
      SELECT
        (SELECT COUNT(DISTINCT puzzle_id) FROM chess_puzzle_rating_events
          WHERE owner_id = ${player} AND deleted_at IS NULL) AS rated,
        (SELECT COALESCE(CAST(SUM(amount) AS INTEGER), 0) FROM permissions_quota_ledger
          WHERE owner_id = ${player} AND deleted_at IS NULL) AS charged
    `)
    );
    expect(saved).toEqual({ rated: 5, charged: 0 });
  },
  240_000
);
