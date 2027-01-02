import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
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

test('solving puzzles costs what the cost model plans, also after a year of them', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  await aMemberArrives(app, 'bob');
  await s.apply(startSpace, 'bob');
  await pass(MINUTE);
  take();
  await s.apply(openPuzzleFeed, 'bob', 'chess');
  await pass(6 * MINUTE);
  expectPlanned('puzzleFeed', take(), { onlineReports: 0 });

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
  await s.apply(moveOnToNextPuzzle, 'bob');
  await s.apply(playUntilSolved, 'bob');
  await pass(6 * MINUTE);
  const singleSolve = take();
  expect(singleSolve.requests).toBeLessThanOrEqual(1);
  expect(singleSolve.statements).toBeLessThanOrEqual(17);
  expect(singleSolve.sentBytes).toBeLessThanOrEqual(4_000);
  expect(singleSolve.onlineReports).toBe(1);

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  expectPlanned('openAfterPuzzles', take(), { onlineReports: 2 });
}, 240_000);

test.each([
  { seconds: 60, uploads: 1, requests: 3 },
  { seconds: 120, uploads: 1, requests: 3 },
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
    expect(take().requests).toBeLessThanOrEqual(requests);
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

test('five fresh solves at 60 seconds each after a year of play keep one upload and stay tiny', async () => {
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
  await s.apply(openPuzzleFeed, 'bob', 'chess');
  await pass(6 * MINUTE);
  await s.apply(playUntilSolved, 'bob');
  await pass(6 * MINUTE);

  const player = present(
    await s.read(playerIdOf, 'bob'),
    'signed-in puzzle player'
  );
  await s.read((world) => seedAYearOfPlay(world, player, 'puzzles'));
  await s.apply(restartApp, 'bob');
  await pass(AFTER_SOLO_FALLBACK_SYNC);

  let posted = 0;
  await s.read(async ({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (path === '/api/mutations') posted++;
    });
  });
  take();
  for (let i = 0; i < 5; i++) {
    await s.apply(moveOnToNextPuzzle, 'bob');
    await s.apply(playUntilSolved, 'bob');
    await pass(60_000);
  }
  await pass(6 * MINUTE);
  const measured = take();
  expect(posted).toBe(1);
  expectPlanned('puzzle', measured, { people: 5, onlineReports: 1 });

  const expectedRated = PUZZLES_IN_A_YEAR + 6;
  const [serverSaved] = await s.read(({ harness }) =>
    harness.serverSql.sqlClient.query(sql<{ rated: number }>`
      SELECT COUNT(DISTINCT puzzle_id) AS rated
      FROM chess_puzzle_rating_events
      WHERE owner_id = ${player} AND deleted_at IS NULL
    `)
  );
  expect(serverSaved).toEqual({ rated: expectedRated });
  const local = present(await s.read(actorLocalSql, 'bob'), 'device database');
  const [localSaved] = await local.query(sql<{ rated: number }>`
    SELECT COUNT(DISTINCT puzzle_id) AS rated
    FROM chess_puzzle_rating_events
    WHERE owner_id = ${player} AND deleted_at IS NULL
  `);
  expect(localSaved).toEqual({ rated: expectedRated });
}, 240_000);
