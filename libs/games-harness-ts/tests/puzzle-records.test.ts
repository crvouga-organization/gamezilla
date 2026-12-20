import { expect, test } from 'bun:test';
import { CHESS_HARNESS_GAME } from '@libs/chess-root-harness-ts/chess-harness-game';
import {
  knownPuzzle,
  knownPuzzlesOf,
  solveKnownPuzzle,
} from '@libs/game-session-harness-ts/puzzle-moves';
import { writeKnownPuzzlePool } from '@libs/game-session-harness-ts/puzzle-pool';
import { readPuzzleOnBoard } from '@libs/game-session-harness-ts/puzzle-probe';
import { puzzleStarts } from '@libs/game-session-harness-ts/puzzle-records';
import {
  closePuzzleApp,
  readRecordedPuzzleResult,
  reopenPuzzleApp,
} from '@libs/game-session-harness-ts/puzzle-result-recovery';
import {
  leavePuzzleForGameChoices,
  moveOnToNextPuzzle,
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
const game = CHESS_HARNESS_GAME;

const press = scenarioAction({
  name: 'pressPuzzleRecordAction',
  act: async (world, label: string) => {
    const page = await actorPage(world, actor);
    const button = Array.from(
      page.querySelectorAll<HTMLElement>('button, [role="button"]')
    ).find((node) => node.textContent?.trim().startsWith(label));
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

async function rate(s: OpenHarness) {
  const id = present(await s.read(readPuzzleOnBoard, actor), 'rated puzzle');
  await s.apply(solveKnownPuzzle, actor, 'chess');
  await s.until((world) => readRecordedPuzzleResult(world, actor, id), {
    maxMs: 15_000,
    pred: (result) => result === 'CleanSolve',
  });
  return id;
}

async function openSetup(s: OpenHarness) {
  const ui = await s.read(actorUi, actor);
  if (!(await ui.get(Handles.gameChoiceSettings('puzzle')).isVisible()))
    await ui.get(Handles.gameMenu('chess')).tap();
  await ui.get(Handles.gameChoiceSettings('puzzle')).tap();
  await ui.get(Handles.chessPuzzleSetup).expect.visible();
}

async function play(s: OpenHarness, id: string) {
  const ui = await s.read(actorUi, actor);
  const board = 'puzzle-sprint-board';
  await ui.get(board).layout();
  for (const action of knownPuzzle(game, id).solution) {
    await s.advanceTime(1000);
    await game.shared.automation.turns.perform(ui, board, action);
  }
}

const single = '1 completed run on this device';
const sprints = 'Last 2 sprints · Average solved 0.5 · Latest vs previous -1';

async function runSprints(s: OpenHarness, first: string, latest: string) {
  await s.apply(press, 'Puzzle sprint');
  await shown(s, 'Puzzles ready: 2');
  await s.apply(press, 'Start 60-second sprint');
  await play(s, latest);
  await s.apply(press, 'Skip puzzle');
  await shown(s, '1 solved · 0 wrong · 1 skipped');
  await shown(s, single);
  await s.apply(press, 'Retry missed puzzles');
  await play(s, first);
  await shown(s, '1 solved · 0 wrong · 0 skipped');
  await shown(s, single);
  await s.apply(press, 'New sprint');
  await s.apply(press, 'Skip puzzle');
  await s.apply(press, 'Skip puzzle');
  await shown(s, sprints);
  await s.apply(press, 'Back to puzzles');
}

async function practiceHistory(s: OpenHarness, first: string, latest: string) {
  await s.apply(press, 'Practice misses');
  await s.advanceTime(65_000);
  await play(s, latest);
  await play(s, first);
  await shown(s, 'Practice complete');
  await shown(s, '2 solved · 0 wrong · 0 skipped');
  await shown(s, 'Best on this device: 1 solved');
  await shown(s, sprints);
  await s.apply(press, 'Run history');
  await shown(s, '2 puzzles missed or skipped across 2 runs');
  const ui = await s.read(actorUi, actor);
  await ui.get('puzzle-practice-theme-mateIn2').tap();
  await play(s, latest);
  await play(s, first);
  await shown(s, 'Practice complete');
  await shown(s, '2 solved · 0 wrong · 0 skipped');
  await shown(s, 'Best on this device: 1 solved');
  await shown(s, sprints);
}

test('Chess sprint and survival keep separate records across an app restart', async () => {
  await using s = await openConformanceHarness();
  const pool = knownPuzzlesOf(game)
    .filter(({ record }) => record.themes.includes('mateIn2'))
    .map(({ record }) => ({ id: record.id, themes: record.themes }));
  expect(pool).toHaveLength(2);
  await s.apply(writeKnownPuzzlePool, 'chess', pool);
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openGamePuzzles, actor, 'chess');
  const first = await rate(s);
  await s.advanceTime(1000);
  await s.apply(moveOnToNextPuzzle, actor);
  const latest = await rate(s);
  expect(latest).not.toBe(first);
  await s.apply(leavePuzzleForGameChoices, actor);

  await openSetup(s);
  await runSprints(s, first, latest);
  await s.apply(press, 'Puzzle survival');
  await shown(s, 'Puzzles ready: 2');
  await shown(s, 'No completed runs on this device yet');
  await s.apply(press, 'Start survival');
  await play(s, latest);
  await play(s, first);
  await shown(s, 'Final streak: 2');
  await shown(s, single);
  await s.apply(press, 'Back to puzzles');

  await s.apply(leavePuzzleForGameChoices, actor);
  await s.apply(closePuzzleApp, actor);
  await s.apply(reopenPuzzleApp, actor, true);
  await openSetup(s);
  await s.apply(press, 'Puzzle survival');
  await shown(s, 'Best streak on this device: 2');
  await shown(s, single);
  await s.apply(press, 'Run history');
  await shown(s, 'Streak 2');
  await shown(s, 'All puzzles played');
  await s.apply(press, 'Back to puzzles');
  await s.apply(press, 'Puzzle sprint');
  await shown(s, 'Best on this device: 1 solved');
  await shown(s, sprints);
  await s.apply(press, 'Run history');
  await shown(s, '0 wrong · 2 skipped');
  await shown(s, '0 wrong · 1 skipped');
  await practiceHistory(s, first, latest);
  expect(await s.read(puzzleStarts, actor)).toEqual([first, latest]);
  for (const id of [first, latest])
    expect(await s.read(readRecordedPuzzleResult, actor, id)).toBe(
      'CleanSolve'
    );
}, 120_000);
