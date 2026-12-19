import { expect, test } from 'bun:test';
import { CHESS_HARNESS_GAME } from '@libs/chess-root-harness-ts/chess-harness-game';
import {
  solveKnownPuzzle,
  theKnownPuzzle,
} from '@libs/game-session-harness-ts/puzzle-moves';
import { writeKnownPuzzlePool } from '@libs/game-session-harness-ts/puzzle-pool';
import { readPuzzleOnBoard } from '@libs/game-session-harness-ts/puzzle-probe';
import { puzzleStarts } from '@libs/game-session-harness-ts/puzzle-records';
import {
  closePuzzleApp,
  readLocalPuzzleResult,
  readRecordedPuzzleResult,
  reopenPuzzleApp,
} from '@libs/game-session-harness-ts/puzzle-result-recovery';
import {
  leavePuzzleForGameChoices,
  openGamePuzzles,
} from '@libs/game-session-harness-ts/puzzle-screen';
import { actorPage } from '@libs/harness-ts/actor-page';
import { actorUi, scenarioAction } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const actor = 'alice';
const puzzle = theKnownPuzzle(CHESS_HARNESS_GAME);
const id = puzzle.record.id;
const best = 'Best streak on this device: 1';

const press = scenarioAction({
  name: 'pressSurvivalButton',
  act: async (world, label: string) => {
    const page = await actorPage(world, actor);
    const button = Array.from(
      page.querySelectorAll<HTMLElement>('button, [role="button"]')
    ).find((node) => node.textContent?.trim() === label);
    present(button, label).focus();
    await (await actorUi(world, actor)).key('enter');
    await world.session.waitForIdle();
  },
});

async function shown(s: OpenHarness, label: string) {
  await s.until(
    async (world) =>
      (await actorPage(world, actor)).textContent?.includes(label) === true,
    { maxMs: 5000 }
  );
}

async function openSurvival(s: OpenHarness) {
  const ui = await s.read(actorUi, actor);
  await ui.get(Handles.gameChoiceSettings('puzzle')).tap();
  await ui.get(Handles.chessPuzzleSetup).expect.visible();
  await s.apply(press, 'Puzzle survival');
  await shown(s, 'Start survival');
}

async function play(s: OpenHarness, moves: readonly string[]) {
  const ui = await s.read(actorUi, actor);
  const board = 'puzzle-sprint-board';
  await ui.get(board).layout();
  for (const action of moves) {
    await s.advanceTime(1000);
    await CHESS_HARNESS_GAME.shared.automation.turns.perform(ui, board, action);
  }
}

async function unchanged(s: OpenHarness) {
  expect(await s.read(puzzleStarts, actor)).toEqual([id]);
  expect(await s.read(readLocalPuzzleResult, actor, id)).toBe('CleanSolve');
  expect(await s.read(readRecordedPuzzleResult, actor, id)).toBe('CleanSolve');
}

test('Chess survival keeps its best streak across a restart and leaves the rated solve intact', async () => {
  await using s = await openConformanceHarness();
  await s.apply(writeKnownPuzzlePool, 'chess', [{ id }]);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openGamePuzzles, actor, 'chess');
  expect(await s.read(readPuzzleOnBoard, actor)).toBe(id);
  await s.apply(solveKnownPuzzle, actor, 'chess');
  await s.until((world) => readRecordedPuzzleResult(world, actor, id), {
    maxMs: 15_000,
    pred: (result) => result === 'CleanSolve',
  });
  await s.apply(leavePuzzleForGameChoices, actor);
  await openSurvival(s);
  await s.apply(press, 'Start survival');
  await play(s, puzzle.solution);
  await shown(s, 'Final streak: 1');
  await shown(s, best);
  await s.apply(press, 'New streak');
  const { at, action } = puzzle.wrongMove;
  await play(s, [...puzzle.solution.slice(0, (at - 1) / 2), action]);
  await shown(s, 'Wrong move on puzzle 1');
  await shown(s, 'Final streak: 0');
  await s.apply(press, 'Retry missed puzzle');
  await play(s, puzzle.solution);
  await shown(s, 'Missed puzzle solved');
  await shown(s, 'Final streak: 0');
  await unchanged(s);
  await s.apply(press, 'Back to puzzles');
  await s.apply(leavePuzzleForGameChoices, actor);
  await s.apply(closePuzzleApp, actor);
  await s.apply(reopenPuzzleApp, actor, true);
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoiceSettings('puzzle')).isVisible()))
    await ui.get(Handles.gameMenu('chess')).tap();
  await openSurvival(s);
  await shown(s, best);
  await unchanged(s);
}, 120_000);
