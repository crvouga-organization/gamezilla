import { Handles } from '@libs/test-ids-shared-ts/handles';
import { ChessBoardFlows } from '@pkgs/chess-board-core-shared-ts/flows';
import {
  isSquare,
  squareFromIndex,
} from '@pkgs/chess-board-core-shared-ts/geometry';
import { chessBoardSquareTestId } from '@pkgs/chess-board-core-shared-ts/probe';
import {
  PUZZLE_HINT_LABEL,
  readPuzzleSolutionLabel,
} from '@pkgs/chess-board-core-shared-ts/puzzle-labels';
import type { Square } from '@pkgs/chess-board-core-shared-ts/types';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import { expectPuzzlePlayable } from './space-gestures';

const MOVE_LIMIT = 16;
const LOOK_LIMIT = 40;
const LOOK_SETTLE_MS = 500;
const SQUARE_COUNT = 64;
/** Looks a requested hint may take to show before it is asked for again. */
const HINT_PATIENCE = 8;

function stripProbe(text: string | null): string {
  return (text ?? '').replace(/​/g, '').trim().toLowerCase();
}

async function solved(ui: Driver): Promise<boolean> {
  return ui.get(Handles.chessPuzzleSummary).isVisible();
}

async function expectedMove(ui: Driver): Promise<string> {
  try {
    return stripProbe(await ui.get(Handles.chessPuzzleExpectedUci).text());
  } catch {
    return '';
  }
}

type Solver = {
  /** The move to play in UCI, or '' while the screen has not said it yet. */
  readonly read: (ui: Driver, played: string) => Promise<string>;
  readonly play: (ui: Driver, from: Square, to: Square) => Promise<void>;
};

/** Test builds print the next move and the board's geometry. */
const PROBED: Solver = {
  read: expectedMove,
  play: (ui, from, to) =>
    new ChessBoardFlows(ui, Handles.chessPuzzleBoard).drag(from, to),
};

function squareId(square: Square): string {
  return chessBoardSquareTestId(Handles.chessPuzzleBoard, square);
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

/**
 * Production builds keep answers off the screen, so the move is learned as a
 * player learns it: one hint marks the piece, a second shows the move. A third
 * would play it for them, so each stage is asked for once unless it never
 * arrives.
 */
function hinted(): Solver {
  let asked = '';
  let waited = 0;
  return {
    read: async (ui, played) => {
      const marks = await boardMarks(ui);
      if (marks.solution !== '')
        return marks.solution === played.slice(0, 4) ? '' : marks.solution;
      const stage = `${played}:${marks.hinted}`;
      waited += 1;
      if (stage !== asked || waited > HINT_PATIENCE) {
        await tap(ui, Handles.chessPuzzleActionHint);
        asked = stage;
        waited = 0;
      }
      return '';
    },
    play: async (ui, from, to) => {
      await tap(ui, squareId(from));
      await tap(ui, squareId(to));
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
    const frame = ui.get(Handles.chessPuzzleBoardFrame);
    if (await frame.isVisible()) await frame.layout();
    const uci = await solver.read(ui, played);
    if (uci.length >= 4 && uci !== played) return uci;
    await ui
      .get(Handles.chessPuzzleSummary)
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
    await ui.get(Handles.chessPuzzleBoard).layout();
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    if (!isSquare(from) || !isSquare(to))
      throw new Error(`the puzzle offered a move on no square: ${uci}`);
    await solver.play(ui, from, to);
    played = uci;
  }
  await expectVisible(ui, Handles.chessPuzzleSummary);
}

export async function solveChessPuzzle(ui: Driver): Promise<void> {
  await solveWith(ui, PROBED);
}

export async function solveChessPuzzleByHint(ui: Driver): Promise<void> {
  await solveWith(ui, hinted());
}

export async function expectNextPuzzleReady(ui: Driver): Promise<void> {
  await tap(ui, Handles.chessPuzzleSummaryNext);
  await ui
    .get(Handles.chessPuzzleSummary)
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  await expectPuzzlePlayable(ui);
}
