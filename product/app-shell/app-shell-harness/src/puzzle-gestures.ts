import { assert, validation } from '@platform/assert-shared/singleton';
import type { Driver, TapPosition } from '@platform/ui-testing-shared/driver';
import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import {
  isSquare,
  squareFromIndex,
} from '@product/chess-board-core-shared/geometry';
import {
  chessBoardPromotionTestId,
  chessBoardSquareTestId,
} from '@product/chess-board-core-shared/probe';
import {
  PUZZLE_HINT_LABEL,
  readPuzzleSolutionLabel,
} from '@product/chess-board-core-shared/puzzle-labels';
import type { Square } from '@product/chess-board-core-shared/types';
import { contentControlDisappeared } from '@product/game-puzzle-harness/content-journey-device';
import { Handles } from '@product/test-ids-shared/handles';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import { expectPuzzlePlayable } from './space-gestures';

const MOVE_LIMIT = 16;
const LOOK_LIMIT = 40;
const LOOK_SETTLE_MS = 500;
const SQUARE_COUNT = 64;
const HINT_PATIENCE = 8;

function stripProbe(text: string | null): string {
  return (text ?? '').replace(/​/g, '').trim().toLowerCase();
}

async function solved(ui: Driver): Promise<boolean> {
  return ui.get(Handles.puzzleFeedSummary).isVisible();
}

async function expectedMove(ui: Driver): Promise<string> {
  try {
    return stripProbe(await ui.get(Handles.puzzleFeedExpectedAction).text());
  } catch {
    return '';
  }
}

type Solver = {
  readonly read: (ui: Driver, played: string) => Promise<string>;
  readonly play: (ui: Driver, from: Square, to: Square) => Promise<void>;
};

const PROBED: Solver = {
  read: expectedMove,
  play: (ui, from, to) =>
    new ChessBoardFlows(ui, Handles.puzzleFeedBoard).drag(from, to),
};

function squareId(square: Square): string {
  return chessBoardSquareTestId(Handles.puzzleFeedBoard, square);
}

async function squarePosition(
  ui: Driver,
  square: Square
): Promise<TapPosition> {
  const board = await ui.get(Handles.puzzleFeedBoard).layout();
  const box = await ui.get(squareId(square)).layout();
  validation.ok(
    board !== null && box !== null,
    `${square} is not on the board`
  );
  assert.positive(board.width, 'chess puzzle board width must be positive');
  assert.positive(board.height, 'chess puzzle board height must be positive');
  return {
    xRatio: (box.x + box.width / 2 - board.x) / board.width,
    yRatio: (box.y + box.height / 2 - board.y) / board.height,
  };
}

async function boardMarks(
  ui: Driver
): Promise<{ readonly hinted: string; readonly solution: string }> {
  let hinted = '';
  for (let index = 0; index < SQUARE_COUNT; index += 1) {
    const square = squareFromIndex(index);
    const label =
      (await ui.get(squareId(square)).attribute('aria-label')) ?? '';
    const solution = readPuzzleSolutionLabel(label);
    if (solution !== null)
      return { hinted, solution: `${solution.from}${solution.to}` };
    if (label.includes(PUZZLE_HINT_LABEL)) hinted = square;
  }
  return { hinted, solution: '' };
}

async function said(ui: Driver): Promise<string> {
  const seen = await ui
    .get('puzzle-assistant')
    .attribute('data-observation')
    .catch(() => null);
  return seen === 'idea' ? seen : '';
}

async function requestHint(ui: Driver): Promise<boolean> {
  if (await solved(ui)) return false;
  await ui.get(Handles.puzzleFeedActionHint).wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    description: 'chess puzzle hint or solved summary',
    visibleOr: [Handles.puzzleFeedSummary],
  });
  if (await solved(ui)) return false;
  if (!(await ui.get(Handles.puzzleFeedActionHint).isVisible())) return false;
  try {
    await tap(ui, Handles.puzzleFeedActionHint);
    return true;
  } catch (error) {
    if (contentControlDisappeared(error) && (await solved(ui))) return false;
    throw error;
  }
}

function hinted(): Solver {
  let asked = '';
  let waited = 0;
  return {
    read: async (ui, played) => {
      const marks = await boardMarks(ui);
      if (marks.solution !== '')
        return marks.solution === played.slice(0, 4) ? '' : marks.solution;
      const stage = `${played}:${marks.hinted}:${await said(ui)}`;
      waited += 1;
      if (stage !== asked || waited > HINT_PATIENCE) {
        if (!(await requestHint(ui))) return '';
        asked = stage;
        waited = 0;
      }
      return '';
    },
    play: async (ui, from, to) => {
      const start = await squarePosition(ui, from);
      const end = await squarePosition(ui, to);
      await ui.get(Handles.puzzleFeedBoard).drag(start, end);
      if (to[1] === '1' || to[1] === '8') {
        const queen = chessBoardPromotionTestId(Handles.puzzleFeedBoard, 'q');
        if (await ui.get(queen).isVisible()) await tap(ui, queen);
      }
    },
  };
}

async function nextMove(
  ui: Driver,
  solver: Solver,
  played: string
): Promise<string | null> {
  for (let look = 0; look < LOOK_LIMIT; look += 1) {
    if (await solved(ui)) return null;
    const frame = ui.get(Handles.puzzleFeedBoardFrame);
    if (await frame.isVisible()) await frame.layout();
    const uci = await solver.read(ui, played);
    if (uci.length >= 4 && uci !== played) return uci;
    await ui
      .get(Handles.puzzleFeedSummary)
      .expect.visible({ timeoutMs: LOOK_SETTLE_MS })
      .catch(() => undefined);
  }
  throw new Error(`the puzzle offered no move after ${played || 'its start'}`);
}

async function solveWith(ui: Driver, solver: Solver): Promise<void> {
  await expectPuzzlePlayable(ui);
  let played = '';
  for (let move = 0; move < MOVE_LIMIT; move += 1) {
    const uci = await nextMove(ui, solver, played);
    if (uci === null) break;
    await ui.get(Handles.puzzleFeedBoard).layout();
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    if (!isSquare(from) || !isSquare(to))
      throw new Error(`the puzzle offered a move on no square: ${uci}`);
    await solver.play(ui, from, to);
    played = uci;
  }
  await expectVisible(ui, Handles.puzzleFeedSummary);
}

export async function solveChessPuzzle(ui: Driver): Promise<void> {
  await solveWith(ui, PROBED);
}

export async function solveChessPuzzleByHint(ui: Driver): Promise<void> {
  await solveWith(ui, hinted());
}

export async function expectNextPuzzleReady(ui: Driver): Promise<void> {
  await tap(ui, Handles.puzzleFeedSummaryNext);
  await ui
    .get(Handles.puzzleFeedSummary)
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  await expectPuzzlePlayable(ui);
}
