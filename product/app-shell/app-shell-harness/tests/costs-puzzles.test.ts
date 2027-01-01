import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { playUntilSolved } from '@product/chess-puzzle-harness/chess-actions';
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

test('solving puzzles costs what the cost model plans, also after a year of them', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  await aMemberArrives(app, 'bob');
  await s.apply(startSpace, 'bob');
  await pass(MINUTE);
  take();
  await s.apply(openPuzzleFeed, 'bob', 'chess');
  await pass(6 * MINUTE);
  expectPlanned('puzzleFeed', take(), { onlineReports: 1 });

  await s.apply(playUntilSolved, 'bob');
  await pass(6 * MINUTE);

  const player = String(await s.read(playerIdOf, 'bob'));
  await s.read((world) => seedAYearOfPlay(world, player, 'puzzles'));
  await s.apply(restartApp, 'bob');
  // Solo screens keep the live socket closed; wait past the 15-minute fallback check
  // so rows seeded behind the device's back on the server are pulled before measuring.
  await pass(16 * MINUTE);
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
  expectPlanned('puzzle', take(), { onlineReports: 1 });

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  expectPlanned('openAfterPuzzles', take(), { onlineReports: 2 });
}, 240_000);
