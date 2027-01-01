import { expect, test } from 'bun:test';
import {
  dailyDayOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  solveKnownPuzzle,
  theKnownPuzzle,
} from '@product/game-session-harness/puzzle-moves';
import { writeKnownPuzzlePool } from '@product/game-session-harness/puzzle-pool';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import { puzzleStarts } from '@product/game-session-harness/puzzle-records';
import {
  goBackToPuzzleFeed,
  leavePuzzleForGameChoices,
  openPuzzleFeed,
} from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const actor = 'alice';
const { id } = theKnownPuzzle(CHESS_HARNESS_GAME).record;
function knownDailyNumber() {
  const calendar =
    CHESS_HARNESS_GAME.shared.turnGame.capabilities.puzzles?.daily;
  const season = present(calendar?.[0], 'Chess daily schedule');
  const index = season.puzzleIds.indexOf(id);
  expect(index).toBeGreaterThanOrEqual(0);
  return season.firstNumber + index;
}

const reachDaily = scenarioAction({
  name: 'reachKnownChessDaily',
  act: async (s) => {
    s.session.scheduler.clock.set(dailyDayOf(knownDailyNumber()) * UTC_DAY_MS);
  },
});

const openDailyLink = scenarioAction({
  name: 'openChessDailyLink',
  act: async (s) => {
    await present(s.actors.get(actor), 'Chess player').openLink(
      `/daily/chess/${knownDailyNumber()}`
    );
    await s.session.waitForIdle();
  },
});

test('a Chess daily link opens the same board with a way back to Daily Puzzle', async () => {
  await using s = await openConformanceHarness();
  await s.apply(reachDaily);
  await s.apply(writeKnownPuzzlePool, 'chess', [{ id }]);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openDailyLink);
  await s.until((world) => readPuzzleOnBoard(world, actor), {
    maxMs: 20_000,
    pred: (puzzle) => puzzle === id,
  });
  await s.apply(goBackInGame, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('puzzle-feed-daily').expect.text('Resume daily puzzle');
  await ui.get(Handles.puzzleFeedSetup).expect.hidden();
}, 120_000);

test('Chess Daily Puzzle plays the scheduled board and Done returns to the daily result', async () => {
  await using s = await openConformanceHarness();
  await s.apply(reachDaily);
  await s.apply(writeKnownPuzzlePool, 'chess', [{ id }, { id: 'TwoRk' }]);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, 'chess');
  const ui = await s.read(actorUi, actor);
  await s.apply(openGameChoice, actor, 'puzzle-daily');
  const play = ui.get('puzzle-feed-daily');
  await play.wait('enabled');
  await ui.get(Handles.puzzleFeedSetup).expect.hidden();
  await play.tap();
  await ui.get(Handles.puzzleFeedBoardFrame).expect.visible();
  expect(await s.read(readPuzzleOnBoard, actor)).toBe(id);
  await s.apply(goBackInGame, actor);
  await play.expect.text('Resume daily puzzle');
  await s.apply(goBackInGame, actor);
  await s.apply(openGameChoice, actor, 'puzzle');
  await ui.get(Handles.puzzleFeedSetup).expect.visible();
  await ui.get(Handles.puzzleFeedPlayScreen).expect.hidden();
  await ui.get(Handles.puzzleFeedStart).expect.hidden();
  await s.apply(goBackInGame, actor);
  await s.apply(openGameChoice, actor, 'puzzle-daily');
  await ui.get(Handles.puzzleFeedBoardFrame).expect.visible();
  expect(await s.read(readPuzzleOnBoard, actor)).toBe(id);
  await s.apply(solveKnownPuzzle, actor, 'chess');
  const done = ui.get(Handles.puzzleFeedSummaryNext);
  await done.expect.text('Done');
  await done.tap();
  await play.expect.text('Replay daily puzzle');
  await s.apply(goBackInGame, actor);
  await s.apply(openGameChoice, actor, 'puzzle-modes');
  await ui.get(Handles.gameChoice('puzzle-daily')).expect.visible();
  expect(await s.read(puzzleStarts, actor)).toEqual([id]);
}, 120_000);

test('Daily Puzzle leaves a different unfinished Chess feed attempt on hold', async () => {
  await using s = await openConformanceHarness();
  await s.apply(reachDaily);
  await s.apply(writeKnownPuzzlePool, 'chess', [{ id: 'TwoRk' }]);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openPuzzleFeed, actor, 'chess');
  await s.apply(leavePuzzleForGameChoices, actor);
  await s.apply(openGameChoice, actor, 'puzzle-daily');
  const ui = await s.read(actorUi, actor);
  await ui
    .get('puzzle-feed-daily-streak')
    .expect.text('Finish your current puzzle first.');
  await ui.get(Handles.puzzleFeedPlayScreen).expect.hidden();
  await s.apply(goBackInGame, actor);
  await s.apply(goBackToPuzzleFeed, actor);
  expect(await s.read(readPuzzleOnBoard, actor)).toBe('TwoRk');
  expect(await s.read(puzzleStarts, actor)).toEqual(['TwoRk']);
}, 120_000);
