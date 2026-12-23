import { expect, test } from 'bun:test';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { chessBoardPromotionTestId } from '@pkgs/chess-board-core-shared-ts/probe';
import {
  PUZZLE_HINT_LABEL,
  puzzleSolutionLabel,
} from '@pkgs/chess-board-core-shared-ts/puzzle-labels';
import type { Square } from '@pkgs/chess-board-core-shared-ts/types';
import type {
  Driver,
  DriverNode,
  TapPosition,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import { solveChessPuzzleByHint } from '../src/puzzle-gestures';

type Move = readonly [Square, Square, 'promote'?];

const BOARD_PX = 320;
const SQUARE_PX = BOARD_PX / 8;

function boxOf(square: string) {
  const x = (square.charCodeAt(0) - 'a'.charCodeAt(0)) * SQUARE_PX;
  const y = (8 - Number(square.charAt(1))) * SQUARE_PX;
  return { x, y, width: SQUARE_PX, height: SQUARE_PX };
}

function squareAt(at: TapPosition): string {
  const file = String.fromCharCode(
    'a'.charCodeAt(0) + Math.floor(at.xRatio * 8)
  );
  return `${file}${8 - Math.floor(at.yRatio * 8)}`;
}

type PuzzleState = {
  ply: number;
  stage: number;
  hints: number;
  promotion?: boolean;
};
const queen = chessBoardPromotionTestId(Handles.chessPuzzleBoard, 'q');

const SQUARE_PREFIX = `${Handles.chessPuzzleBoard}-square-`;

function labelOf(
  line: readonly Move[],
  state: PuzzleState,
  square: string
): string {
  const [from, to] = line[state.ply] ?? [];
  if (from !== square || to === undefined || state.stage === 0)
    return `${square}, empty`;
  return state.stage === 1
    ? `${square}, ${PUZZLE_HINT_LABEL}`
    : `${square}, ${puzzleSolutionLabel(from, to)}`;
}

function takeHint(state: PuzzleState, id: string): void {
  if (id === queen && state.promotion) {
    state.promotion = false;
    state.ply += 1;
    return;
  }
  if (id !== Handles.chessPuzzleActionHint) return unused();
  state.hints += 1;
  state.stage += 1;
  if (state.stage > 2) throw new Error('The answer was played for them');
}

function play(
  line: readonly Move[],
  state: PuzzleState,
  drag: { readonly start: TapPosition; readonly end: TapPosition }
): void {
  const [from, to] = line[state.ply] ?? [];
  if (squareAt(drag.start) !== from || squareAt(drag.end) !== to) return;
  if (line[state.ply]?.[2] === 'promote') state.promotion = true;
  else state.ply += 1;
  state.stage = 0;
}

function puzzleNode(
  line: readonly Move[],
  state: PuzzleState,
  id: string
): DriverNode {
  if (id.endsWith('-probe') || id === Handles.chessPuzzleExpectedUci)
    throw new Error(`${id} is not on a production screen`);
  const square = id.startsWith(SQUARE_PREFIX)
    ? id.slice(SQUARE_PREFIX.length)
    : null;
  const shown = () =>
    (id !== queen || state.promotion === true) &&
    id !== Handles.chessPuzzleEmptyPool &&
    (id !== Handles.chessPuzzleSummary || state.ply === line.length);
  const check = async () => {
    if (!shown()) throw new Error(`${id} is not shown`);
  };
  return {
    get: unused,
    attribute: async () =>
      square === null ? null : labelOf(line, state, square),
    tap: async () => takeHint(state, id),
    tapAt: unused,
    drag: async (start, end) => play(line, state, { start, end }),
    layout: async () =>
      square === null
        ? { x: 0, y: 0, width: BOARD_PX, height: BOARD_PX }
        : boxOf(square),
    input: unused,
    selectFile: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    wait: check,
    expect: { visible: check, hidden: unused, text: unused },
    isVisible: async () => shown(),
    text: async () => '',
  };
}

function productionPuzzle(line: readonly Move[]) {
  const state: PuzzleState = { ply: 0, stage: 0, hints: 0 };
  const ui: Driver = {
    kind: 'production-puzzle',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => puzzleNode(line, state, id),
  };
  return { ui, state, solved: () => state.ply === line.length };
}

function unused(): never {
  throw new Error('Unexpected puzzle gesture');
}

// regression: live-puzzle-journey-waited-for-hidden-answers
test('a puzzle is solved with its hints where answers are not shown', async () => {
  const puzzle = productionPuzzle([
    ['e2', 'e4'],
    ['d1', 'h5'],
  ]);
  await solveChessPuzzleByHint(puzzle.ui);
  expect(puzzle.solved()).toBe(true);
  expect(puzzle.state.hints).toBe(4);
});

test('a hinted pawn promotion uses the visible queen choice and a normal back-rank move needs no choice', async () => {
  const puzzle = productionPuzzle([
    ['f7', 'f8', 'promote'],
    ['h6', 'h8'],
  ]);
  await solveChessPuzzleByHint(puzzle.ui);
  expect(puzzle.solved()).toBe(true);
  expect(puzzle.state.hints).toBe(4);
});

test('a puzzle that finishes while scanning squares does not wait on the removed hint button', async () => {
  const line: readonly Move[] = [['a7', 'a8']];
  const state: PuzzleState = { ply: 0, stage: 0, hints: 0 };
  let revealSummary = false;
  let squareReadsAfterPlay = 0;
  const ui: Driver = {
    kind: 'production-puzzle',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => {
      const base = puzzleNode(line, state, id);
      const isSolved = () => state.ply === line.length && revealSummary;
      const visible = () => {
        if (id === Handles.chessPuzzleSummary) return isSolved();
        if (id === Handles.chessPuzzleActionHint) return !isSolved();
        return id !== queen && id !== Handles.chessPuzzleEmptyPool;
      };
      return {
        ...base,
        attribute: async (name) => {
          if (id.startsWith(SQUARE_PREFIX) && state.ply === line.length) {
            squareReadsAfterPlay += 1;
            if (squareReadsAfterPlay === 10) revealSummary = true;
          }
          return base.attribute(name);
        },
        tap: async () => {
          if (id === Handles.chessPuzzleActionHint && !visible()) {
            throw new Error(
              'Timed out waiting for chess-puzzle-action-hint after puzzle solved'
            );
          }
          return base.tap();
        },
        wait: async (_state, options) => {
          if (visible()) return;
          if (
            options?.visibleOr?.includes(Handles.chessPuzzleSummary) &&
            isSolved()
          )
            return;
          throw new Error(`${id} is not shown`);
        },
        isVisible: async () => visible(),
        expect: {
          ...base.expect,
          visible: async () => {
            if (!visible()) throw new Error(`${id} is not shown`);
          },
        },
      };
    },
  };

  await solveChessPuzzleByHint(ui);
  expect(revealSummary).toBe(true);
  expect(state.hints).toBe(2);
});
