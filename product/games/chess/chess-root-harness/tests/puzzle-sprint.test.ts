import { expect, test } from 'bun:test';
import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import { playUntilSolved } from '@product/chess-puzzle-harness/chess-actions';
import { readLocalPuzzleRow } from '@product/chess-puzzle-harness/chess-puzzle-data';
import { squaresOfUci } from '@product/chess-puzzle-harness/uci-squares';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import {
  isPuzzleAttemptRated,
  readPuzzleOnBoard,
} from '@product/game-session-harness/puzzle-probe';
import { puzzleStarts } from '@product/game-session-harness/puzzle-records';
import {
  readLocalPuzzleResult,
  readRecordedPuzzleResult,
} from '@product/game-session-harness/puzzle-result-recovery';
import {
  leavePuzzleForGameChoices,
  openPuzzleFeed,
} from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-chess-harness';

const actor = 'alice';
const press = scenarioAction({
  name: 'pressSprintAction',
  act: async (world, label: string) => {
    const page = await actorPage(world, actor);
    const choice = Array.from(
      page.querySelectorAll<HTMLElement>('button, [role="button"]')
    ).find((node) => node.textContent?.trim() === label);
    if (!choice) throw new Error('Missing button ' + label);
    choice.focus();
    await (await actorUi(world, actor)).key('enter');
    await world.session.waitForIdle();
  },
});

test('a synced rated Chess solve can be played in a sprint without spending another rated start', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openPuzzleFeed, actor, CHESS_GAME_ID);
  expect(await s.read(isPuzzleAttemptRated, actor)).toBe(true);
  const id = await s.read(readPuzzleOnBoard, actor);
  if (!id) throw new Error('No rated puzzle');
  const row = await s.read(readLocalPuzzleRow, actor, id);
  if (!row) throw new Error('No synced position');
  await s.apply(playUntilSolved, actor);
  await s.until((world) => readLocalPuzzleResult(world, actor, id), {
    maxMs: 15_000,
    pred: (outcome) => outcome === 'CleanSolve',
  });
  await s.apply(leavePuzzleForGameChoices, actor);
  const ui = await s.read(actorUi, actor);
  await s.apply(openSpaceMode, actor, 'puzzle-sprint', CHESS_GAME_ID);
  await s.apply(press, 'Start 60-second sprint');
  const board = new ChessBoardFlows(ui, 'puzzle-challenge-board');
  await ui.get('puzzle-challenge-board').layout();
  for (const move of row.moves.split(' ').filter((_, i) => i % 2 === 1)) {
    await s.until(async () => (await board.readProbe()).interactive, {
      maxMs: 3000,
    });
    const { from, to } = squaresOfUci(move);
    await board.drag(from, to);
  }
  await s.until(
    async (world) =>
      (await actorPage(world, actor)).textContent?.includes(
        '1 solved · 0 wrong · 0 skipped'
      ) === true,
    { maxMs: 3000 }
  );
  await s.apply(press, 'Game menu');
  await ui.get(Handles.spaceModes).expect.visible();
  expect(await s.read(puzzleStarts, actor)).toEqual([id]);
  expect(await s.read(readRecordedPuzzleResult, actor, id)).toBe('CleanSolve');
}, 120_000);
