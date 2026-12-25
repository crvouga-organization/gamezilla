import { expect, test } from 'bun:test';
import {
  decodeNumberlinkDefinition,
  encodeNumberlinkDefinition,
  validateNumberlinkDefinition,
} from '@libs/numberlink-shared-ts/numberlink-definition';
import {
  extendNumberlinkDrawing,
  startNumberlinkDrawing,
} from '@libs/numberlink-shared-ts/numberlink-drawing';
import {
  formatNumberlinkNotation,
  parseNumberlinkNotation,
} from '@libs/numberlink-shared-ts/numberlink-notation';
import {
  definitionOfNotation,
  notationOfDefinition,
} from '@libs/numberlink-shared-ts/numberlink-notation-definition';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { solveNumberlink } from '@libs/numberlink-shared-ts/numberlink-solver';
import { findNumberlinkSolution } from '@libs/numberlink-shared-ts/numberlink-solver-fast';
import {
  numberlinkComplete,
  validateNumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-state';
import { numberlinkSymmetryKey } from '@libs/numberlink-shared-ts/numberlink-symmetry';
import { touching } from '@libs/numberlink-shared-ts/numberlink-terrain';
import {
  type NumberlinkDefinition,
  neighbors,
  type WrapMode,
} from '@libs/numberlink-shared-ts/numberlink-types';

function simpleBoard(
  width: number,
  height: number,
  wrap: WrapMode,
  hex = false
): NumberlinkDefinition {
  return {
    format: 1,
    width,
    height,
    wrap,
    ...(hex ? { hex: true } : {}),
    coverage: 'all',
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
      },
    ],
  };
}

test('wrap notation parses, formats and round trips through definition JSON', () => {
  for (const mode of ['x', 'y', 'xy'] as const) {
    const text = `NL1:A2A/B2B/C2C/D2D;wrap=${mode}`;
    const parsed = parseNumberlinkNotation(text);
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) throw new Error('expected valid wrap notation');
    expect(formatNumberlinkNotation(parsed.value)).toBe(text);
    const board = definitionOfNotation(parsed.value);
    expect(board.valid).toBe(true);
    if (!board.valid) throw new Error('expected playable wrap board');
    expect(board.value.wrap).toBe(mode);
    const encoded = encodeNumberlinkDefinition(board.value);
    expect(decodeNumberlinkDefinition(encoded)).toEqual({
      valid: true,
      value: board.value,
    });
    const back = notationOfDefinition(board.value);
    expect(back.valid).toBe(true);
    if (back.valid) expect(formatNumberlinkNotation(back.value)).toBe(text);
  }
  expect(parseNumberlinkNotation('NL1:A1A/3/3;wrap=z').valid).toBe(false);
});

test('wrap validation enforces minimum dimensions and even hex row count', () => {
  expect(validateNumberlinkDefinition(simpleBoard(2, 3, 'x')).valid).toBe(
    false
  );
  expect(validateNumberlinkDefinition(simpleBoard(3, 2, 'y')).valid).toBe(
    false
  );
  expect(validateNumberlinkDefinition(simpleBoard(4, 3, 'y', true)).valid).toBe(
    false
  );
  expect(
    validateNumberlinkDefinition(simpleBoard(4, 4, 'xy', true)).valid
  ).toBe(true);
});

test('paths wrap across opposite borders and solve with both solvers', () => {
  const torus = decodeNumberlinkDefinition('NL1:1AB1/4/C2C/1AB1;wrap=xy');
  expect(torus.valid).toBe(true);
  if (!torus.valid) throw new Error('expected valid torus board');
  const board = torus.value;

  expect(touching(board, { x: 0, y: 2 }, { x: 3, y: 2 })).toBe(true);
  expect(touching(board, { x: 1, y: 0 }, { x: 1, y: 3 })).toBe(true);
  expect(neighbors(board, { x: 0, y: 0 })).toHaveLength(4);

  const start = startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 2 });
  expect(start).not.toBeNull();
  if (!start) throw new Error('expected drawing start');
  const wrapped = extendNumberlinkDrawing(board, start, { x: 3, y: 2 });
  expect(wrapped.outcome).toBe('extended');
  expect(wrapped.drawing.cells).toEqual([
    { x: 0, y: 2 },
    { x: 3, y: 2 },
  ]);

  const fast = findNumberlinkSolution(board, 2_000);
  expect(fast).not.toBeNull();
  if (fast) expect(numberlinkComplete(board, fast)).toBe(true);

  const solved = solveNumberlink(board, { checkUniqueness: true });
  expect(solved.status).toBe('solved');
  if (solved.status === 'solved') {
    expect(numberlinkComplete(board, solved.solution)).toBe(true);
  }
});

test('bridges on wrapped borders preserve straight lanes', () => {
  const notation = 'NL1:A1B/3/A1B;bridge=A2;holes=B3;wrap=x';
  const decoded = decodeNumberlinkDefinition(notation);
  expect(decoded.valid).toBe(true);
  if (!decoded.valid) throw new Error('expected valid bridge-wrap board');
  const board = decoded.value;
  const complete = {
    paths: [
      {
        pairId: 'A',
        cells: [
          { x: 0, y: 0 },
          { x: 0, y: 1 },
          { x: 0, y: 2 },
        ],
      },
      {
        pairId: 'B',
        cells: [
          { x: 2, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
          { x: 2, y: 1 },
          { x: 2, y: 2 },
        ],
      },
    ],
  };
  expect(numberlinkComplete(board, complete)).toBe(true);
  const invalidTurn = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 2, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
          { x: 0, y: 2 },
        ],
      },
    ],
  };
  expect(validateNumberlinkState(board, invalidTurn).valid).toBe(false);
  expect(numberlinkPuzzleContent.solver?.solve(notation).status).toBe('solved');
});

test('symmetry key swaps wrap=x and wrap=y under transposition', () => {
  const horiz = parseNumberlinkNotation('NL1:A1A/3/B1B;wrap=x');
  const vert = parseNumberlinkNotation('NL1:A1B/3/A1B;wrap=y');
  expect(horiz.valid && vert.valid).toBe(true);
  if (horiz.valid && vert.valid) {
    expect(numberlinkSymmetryKey(horiz.value)).toBe(
      numberlinkSymmetryKey(vert.value)
    );
  }
});
