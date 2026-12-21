import { expect, test } from 'bun:test';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import {
  extendNumberlinkDrawing,
  startNumberlinkDrawing,
} from '@libs/numberlink-shared-ts/numberlink-drawing';
import {
  autoFinishForced,
  autoFinishOnRelease,
  createStrokeFlags,
  finishNumberlinkStroke,
  resetStrokeFlags,
  stepNumberlinkStroke,
} from '@libs/numberlink-shared-ts/numberlink-drawing-assist';
import {
  applyNumberlinkAction,
  numberlinkComplete,
  validateNumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  Cell,
  NumberlinkDefinition,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import { rowBoard } from './numberlink-fixtures';

const BOARD = rowBoard(5, 4).definition;

function openBoard(
  width: number,
  height: number,
  extra?: Partial<NumberlinkDefinition>
): NumberlinkDefinition {
  return {
    format: 1,
    width,
    height,
    coverage: 'all',
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: width - 1, y: height - 1 },
        ],
      },
    ],
    ...extra,
  };
}

test('diagonal corner jump prefers continuing stroke momentum over zigzagging', () => {
  const board = openBoard(4, 4);
  let drawing = present(
    startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  drawing = extendNumberlinkDrawing(board, drawing, { x: 1, y: 0 }).drawing;
  const move = extendNumberlinkDrawing(board, drawing, { x: 2, y: 1 });
  expect(move.outcome).toBe('extended');
  expect(move.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 1 },
  ]);
});

test('diagonal corner jump avoids cutting an existing saved pipe when an empty corner exists', () => {
  const board = openBoard(4, 4, {
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 3, y: 3 },
        ],
      },
      {
        id: 'B',
        label: '2',
        color: 'blue',
        endpoints: [
          { x: 3, y: 0 },
          { x: 3, y: 1 },
        ],
      },
    ],
  });
  const saved: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 3, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
        ],
      },
    ],
  };
  let drawing = present(
    startNumberlinkDrawing(board, saved, { x: 0, y: 0 }),
    'start'
  );
  drawing = extendNumberlinkDrawing(
    board,
    drawing,
    { x: 1, y: 0 },
    saved
  ).drawing;
  const move = extendNumberlinkDrawing(board, drawing, { x: 2, y: 1 }, saved);
  expect(move.outcome).toBe('extended');
  expect(move.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ]);
});

test('diagonal corner jump routes around another pair endpoint', () => {
  const board = openBoard(4, 4, {
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 3, y: 3 },
        ],
      },
      {
        id: 'B',
        label: '2',
        color: 'blue',
        endpoints: [
          { x: 2, y: 0 },
          { x: 3, y: 0 },
        ],
      },
    ],
  });
  let drawing = present(
    startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  drawing = extendNumberlinkDrawing(board, drawing, { x: 1, y: 0 }).drawing;
  const move = extendNumberlinkDrawing(board, drawing, { x: 2, y: 1 });
  expect(move.outcome).toBe('extended');
  expect(move.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ]);
});

test('non-continuous multi-cell jump fills missing cells around walls and holes', () => {
  const board = openBoard(5, 4, {
    holes: [{ x: 1, y: 0 }],
    walls: [
      [
        { x: 2, y: 1 },
        { x: 2, y: 2 },
      ],
    ],
  });
  const start = present(
    startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  const move = extendNumberlinkDrawing(board, start, { x: 3, y: 2 });
  expect(move.outcome).toBe('extended');
  expect(move.drawing.cells.at(-1)).toEqual({ x: 3, y: 2 });
  expect(applyNumberlinkAction(board, { paths: [] }, move.drawing).valid).toBe(
    true
  );
});

test('single-obstacle straight jump slips cleanly around an endpoint only through empty space', () => {
  const board = openBoard(4, 3, {
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 3, y: 0 },
        ],
      },
      {
        id: 'B',
        label: '2',
        color: 'blue',
        endpoints: [
          { x: 1, y: 0 },
          { x: 3, y: 2 },
        ],
      },
    ],
  });
  const start = present(
    startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  const slipped = extendNumberlinkDrawing(board, start, { x: 2, y: 0 });
  expect(slipped.outcome).toBe('extended');
  expect(slipped.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 0 },
  ]);

  const blockedState: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 3, y: 2 },
        ],
      },
    ],
  };
  const refused = extendNumberlinkDrawing(
    board,
    start,
    { x: 2, y: 0 },
    blockedState
  );
  expect(refused.outcome).toBe('blocked');
  expect(refused.drawing).toBe(start);
});

test('autoFinishForced snaps at a hard dead-end before its terminal', () => {
  const decoded = decodeNumberlinkDefinition('NL1:A1AB/CD2/1C2/D2B');
  expect(decoded.valid).toBe(true);
  if (!decoded.valid) throw new Error('expected valid board');
  const snapped = autoFinishForced(
    decoded.value,
    { paths: [] },
    {
      pairId: 'A',
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    }
  );
  expect(snapped).toEqual({
    pairId: 'A',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  });
});

test('autoFinishForced snaps on the last cell completing the puzzle but not on open cells', () => {
  const threeByThree = rowBoard(3, 3).definition;
  const openMove = {
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  expect(autoFinishForced(threeByThree, { paths: [] }, openMove)).toBeNull();

  const almostDone: NumberlinkState = {
    paths: [
      { pairId: 'row-1', cells: [0, 1, 2].map((x) => ({ x, y: 1 })) },
      { pairId: 'row-2', cells: [0, 1, 2].map((x) => ({ x, y: 2 })) },
    ],
  };
  const completed = autoFinishForced(threeByThree, almostDone, openMove);
  expect(completed).toEqual({
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  });
  if (completed) {
    const applied = applyNumberlinkAction(threeByThree, almostDone, completed);
    expect(
      applied.valid && numberlinkComplete(threeByThree, applied.value)
    ).toBe(true);
  }
});

test('autoFinishOnRelease snaps on soft corridors and magnetic edge pull, not open center release', () => {
  const board = rowBoard(3, 3).definition;
  const openDrawing = {
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  expect(
    autoFinishOnRelease(board, { paths: [] }, openDrawing, { x: 1.5, y: 0.5 })
  ).toBeNull();

  const expected = {
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  };
  expect(
    autoFinishOnRelease(board, { paths: [] }, openDrawing, { x: 1.8, y: 0.5 })
  ).toEqual(expected);

  const boxedState: NumberlinkState = {
    paths: [{ pairId: 'row-1', cells: [0, 1, 2].map((x) => ({ x, y: 1 })) }],
  };
  expect(
    autoFinishOnRelease(board, boxedState, openDrawing, { x: 1.5, y: 0.5 })
  ).toEqual(expected);
});

test('finishNumberlinkStroke auto-finishes and stepNumberlinkStroke tracks overshoot and holes', () => {
  const board = rowBoard(3, 3).definition;
  const openDrawing = {
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  const expected = {
    pairId: 'row-0',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  };
  const flags = createStrokeFlags();
  expect(
    finishNumberlinkStroke(board, { paths: [] }, flags, {
      current: openDrawing,
      cursor: { x: 1.85, y: 0.5 },
    })
  ).toEqual(expected);
  expect(
    finishNumberlinkStroke(board, { paths: [] }, flags, {
      current: openDrawing,
      cursor: { x: 1.5, y: 0.5 },
    })
  ).toEqual(openDrawing);

  const overshootBoard = decodeNumberlinkDefinition('NL1:A1AB/4/4/B3');
  if (!overshootBoard.valid) throw new Error('expected valid board');
  const start = present(
    startNumberlinkDrawing(overshootBoard.value, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  resetStrokeFlags(flags);
  const pastEnd = stepNumberlinkStroke(
    overshootBoard.value,
    { paths: [] },
    flags,
    { current: start, at: { x: 3, y: 0 }, outside: false }
  );
  expect(pastEnd.drawing.cells).toHaveLength(3);
  expect(flags.overshot).toBe(true);

  const withHole = decodeNumberlinkDefinition('NL1:A1A/3/3;holes=B2');
  if (!withHole.valid) throw new Error('expected valid hole board');
  const holeStart = present(
    startNumberlinkDrawing(withHole.value, { paths: [] }, { x: 0, y: 0 }),
    'holeStart'
  );
  expect(
    extendNumberlinkDrawing(withHole.value, holeStart, { x: 1, y: 1 }).outcome
  ).toBe('blocked');
});

test('dense 20x20 non-adjacent bridging remains valid across repeated jumps', () => {
  const dense = rowBoard(20, 20).definition;
  const start = present(
    startNumberlinkDrawing(dense, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  for (let i = 0; i < 100; i++) {
    const move = extendNumberlinkDrawing(dense, start, {
      x: 3 + (i % 6),
      y: 2 + (i % 4),
    });
    expect(move.outcome).toBe('extended');
    expect(
      applyNumberlinkAction(dense, { paths: [] }, move.drawing).valid
    ).toBe(true);
  }
});

test('random non-adjacent jumps always preserve valid, duplicate-free Numberlink paths', () => {
  const jumpStroke = fc.record({
    start: fc.record({
      x: fc.integer({ min: 0, max: 4 }),
      y: fc.integer({ min: 0, max: 3 }),
    }),
    targets: fc.array(
      fc.record({
        x: fc.integer({ min: 0, max: 4 }),
        y: fc.integer({ min: 0, max: 3 }),
      }),
      { maxLength: 16 }
    ),
  });

  assertProperty(
    'non-adjacent jump strokes',
    fc.property(fc.array(jumpStroke, { maxLength: 8 }), (strokes) => {
      let state: NumberlinkState = { paths: [] };
      for (const stroke of strokes) {
        let drawing = startNumberlinkDrawing(BOARD, state, stroke.start);
        if (drawing === null) continue;
        for (const target of stroke.targets) {
          drawing = extendNumberlinkDrawing(
            BOARD,
            drawing,
            target,
            state
          ).drawing;
          const forced = autoFinishForced(BOARD, state, drawing);
          if (forced !== null) drawing = forced;
        }
        const unique = new Set(drawing.cells.map((c: Cell) => `${c.x},${c.y}`));
        expect(unique.size).toBe(drawing.cells.length);
        const applied = applyNumberlinkAction(BOARD, state, drawing);
        expect(applied.valid).toBe(true);
        if (applied.valid) {
          expect(validateNumberlinkState(BOARD, applied.value).valid).toBe(
            true
          );
          state = applied.value;
        }
      }
    })
  );
});
