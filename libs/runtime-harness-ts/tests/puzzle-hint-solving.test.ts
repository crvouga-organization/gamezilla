import { expect, test } from 'bun:test';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  PUZZLE_HINT_LABEL,
  puzzleSolutionLabel,
} from '@pkgs/chess-board-core-shared-ts/puzzle-labels';
import type { Square } from '@pkgs/chess-board-core-shared-ts/types';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import { solveChessPuzzleByHint } from '../src/puzzle-gestures';

type Move = readonly [Square, Square];

/** A production puzzle screen: no probes, only Hint, square labels and taps. */
function productionPuzzle(line: readonly Move[]) {
  const state = { ply: 0, stage: 0, from: '', hints: 0 };
  const squares = `${Handles.chessPuzzleBoard}-square-`;
  const solved = () => state.ply === line.length;
  function label(square: string): string {
    const [from, to] = line[state.ply] ?? [];
    if (from !== square || to === undefined || state.stage === 0)
      return `${square}, empty`;
    return state.stage === 1
      ? `${square}, ${PUZZLE_HINT_LABEL}`
      : `${square}, ${puzzleSolutionLabel(from, to)}`;
  }
  function tapped(id: string): void {
    if (id === Handles.chessPuzzleActionHint) {
      state.hints += 1;
      state.stage += 1;
      if (state.stage > 2) throw new Error('The answer was played for them');
      return;
    }
    const square = id.slice(squares.length);
    const [from, to] = line[state.ply] ?? [];
    if (square === from) state.from = square;
    if (square !== to || state.from !== from) return;
    state.ply += 1;
    state.stage = 0;
  }
  function node(id: string): DriverNode {
    if (id.endsWith('-probe') || id === Handles.chessPuzzleExpectedUci)
      throw new Error(`${id} is not on a production screen`);
    const shown = () =>
      id !== Handles.chessPuzzleEmptyPool &&
      (id !== Handles.chessPuzzleSummary || solved());
    const check = async () => {
      if (!shown()) throw new Error(`${id} is not shown`);
    };
    return {
      get: unused,
      attribute: async () =>
        id.startsWith(squares) ? label(id.slice(squares.length)) : null,
      tap: async () => tapped(id),
      tapAt: unused,
      drag: unused,
      layout: async () => ({ x: 0, y: 0, width: 320, height: 320 }),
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
  const ui: Driver = {
    kind: 'production-puzzle',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: node,
  };
  return { ui, state, solved };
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
