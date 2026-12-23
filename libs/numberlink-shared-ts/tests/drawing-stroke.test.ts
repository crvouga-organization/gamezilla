import { expect, test } from 'bun:test';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import {
  extendNumberlinkDrawing,
  startNumberlinkDrawing,
} from '@libs/numberlink-shared-ts/numberlink-drawing';
import {
  autoFinishOnRelease,
  createStrokeFlags,
  finishNumberlinkStroke,
  planStraightCells,
  resetStrokeFlags,
  stepNumberlinkStroke,
  trySmoothStrokeSegment,
} from '@libs/numberlink-shared-ts/numberlink-drawing-assist';
import { applyNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  NumberlinkDefinition,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { rowBoard } from './numberlink-fixtures';

function boardOf(notation: string): NumberlinkDefinition {
  const decoded = decodeNumberlinkDefinition(notation);
  if (!decoded.valid) throw new Error(`Invalid board: ${notation}`);
  return decoded.value;
}

test('stepNumberlinkStroke handles forced snap, duplicate cell guard, and overshoot', () => {
  const board = boardOf('NL1:A1AB/CD2/1C2/D2B');
  const state: NumberlinkState = { paths: [] };
  const flags = createStrokeFlags();
  const start = present(
    startNumberlinkDrawing(board, state, { x: 0, y: 0 }),
    'start'
  );

  const snapped = stepNumberlinkStroke(board, state, flags, {
    current: start,
    at: { x: 1, y: 0 },
    outside: false,
  });
  expect(snapped.outcome).toBe('extended');
  expect(snapped.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ]);
  const matched = snapped.drawing;

  expect(
    stepNumberlinkStroke(board, state, flags, {
      current: matched,
      at: { x: 1, y: 0 },
      outside: false,
    }).drawing
  ).toBe(matched);

  stepNumberlinkStroke(board, state, flags, {
    current: matched,
    at: { x: 2, y: 0 },
    outside: false,
  });
  stepNumberlinkStroke(board, state, flags, {
    current: matched,
    at: { x: 3, y: 0 },
    outside: false,
  });
  expect(flags.overshot).toBe(true);
  expect(
    stepNumberlinkStroke(board, state, flags, {
      current: matched,
      at: { x: 1, y: 0 },
      outside: false,
    }).drawing
  ).toBe(matched);

  stepNumberlinkStroke(board, state, flags, {
    current: matched,
    at: { x: 2, y: 0 },
    outside: false,
  });
  expect(flags.overshot).toBe(false);
});

test('stepNumberlinkStroke tracks retraction, blocking, recovery, and finishNumberlinkStroke', () => {
  const board = boardOf('NL1:A1AB/CD2/1C2/D2B');
  const state: NumberlinkState = { paths: [] };
  const flags = createStrokeFlags();
  const matched = {
    pairId: 'A',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  };

  const retracted = stepNumberlinkStroke(board, state, flags, {
    current: matched,
    at: { x: 1, y: 0 },
    outside: false,
  });
  expect(retracted.outcome).toBe('backtracked');
  expect(flags.retractedFromMatch).toBe(true);
  expect(
    finishNumberlinkStroke(board, state, flags, { current: retracted.drawing })
  ).toEqual(retracted.drawing);

  resetStrokeFlags(flags);
  const blocked = stepNumberlinkStroke(board, state, flags, {
    current: retracted.drawing,
    at: { x: 1, y: 1 },
    outside: false,
  });
  expect(blocked.blocked).toBe(true);
  expect(flags.releaseBlocked).toBe(true);
  expect(
    finishNumberlinkStroke(board, state, flags, { current: blocked.drawing })
  ).toBeNull();

  const recovered = stepNumberlinkStroke(board, state, flags, {
    current: blocked.drawing,
    at: { x: 0, y: 0 },
    outside: false,
  });
  expect(recovered.outcome).toBe('backtracked');
  expect(flags.releaseBlocked).toBe(false);
});

test('trySmoothStrokeSegment smooths around obstacles and yields on simple or blocked segments', () => {
  const board = boardOf('NL1:AB1B/4/3A/4');
  const state: NumberlinkState = { paths: [] };
  const flags = createStrokeFlags();
  const start = present(
    startNumberlinkDrawing(board, state, { x: 0, y: 0 }),
    'start'
  );

  expect(
    trySmoothStrokeSegment(board, state, flags, {
      current: start,
      cells: [{ x: 0, y: 1 }],
      outside: false,
    })
  ).toBeNull();

  const around = trySmoothStrokeSegment(board, state, flags, {
    current: start,
    cells: [
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ],
    outside: false,
  });
  expect(around?.outcome).toBe('extended');
  expect(around?.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ]);

  expect(
    trySmoothStrokeSegment(board, state, flags, {
      current: start,
      cells: [
        { x: 0, y: 1 },
        { x: 0, y: 2 },
      ],
      outside: false,
    })
  ).toBeNull();
});

test('trySmoothStrokeSegment avoids saved pipes when an open route exists and yields otherwise', () => {
  const openBoard = boardOf('NL1:A2B/4/4/A2B');
  const flags = createStrokeFlags();
  const start = present(
    startNumberlinkDrawing(openBoard, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );

  const partialPipe: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 3, y: 0 },
          { x: 2, y: 0 },
          { x: 1, y: 0 },
        ],
      },
    ],
  };
  const dodged = trySmoothStrokeSegment(openBoard, partialPipe, flags, {
    current: start,
    cells: [
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ],
    outside: false,
  });
  expect(dodged?.drawing.cells).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ]);

  const blockingPipe: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 3, y: 0 },
          { x: 2, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    ],
  };
  expect(
    trySmoothStrokeSegment(openBoard, blockingPipe, flags, {
      current: start,
      cells: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
      outside: false,
    })
  ).toBeNull();
});

test('autoFinishOnRelease magnetic pull works in all four directions and skips hex or mismatched cells', () => {
  const board = boardOf('NL1:A1A/3/3');
  const rightDraw = {
    pairId: 'A',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  expect(
    autoFinishOnRelease(board, { paths: [] }, rightDraw, { x: 1.8, y: 0.5 })
  ).not.toBeNull();
  expect(
    autoFinishOnRelease(board, { paths: [] }, rightDraw, { x: 0.8, y: 0.5 })
  ).toBeNull();

  const leftDraw = {
    pairId: 'A',
    cells: [
      { x: 2, y: 0 },
      { x: 1, y: 0 },
    ],
  };
  expect(
    autoFinishOnRelease(board, { paths: [] }, leftDraw, { x: 1.2, y: 0.5 })
  ).not.toBeNull();

  const vert = boardOf('NL1:A2/3/A2');
  const downDraw = {
    pairId: 'A',
    cells: [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
    ],
  };
  expect(
    autoFinishOnRelease(vert, { paths: [] }, downDraw, { x: 0.5, y: 1.8 })
  ).not.toBeNull();
  const upDraw = {
    pairId: 'A',
    cells: [
      { x: 0, y: 2 },
      { x: 0, y: 1 },
    ],
  };
  expect(
    autoFinishOnRelease(vert, { paths: [] }, upDraw, { x: 0.5, y: 1.2 })
  ).not.toBeNull();

  const hex = boardOf('NL1:A1A/3/3;hex=1');
  expect(
    autoFinishOnRelease(hex, { paths: [] }, rightDraw, { x: 1.8, y: 0.5 })
  ).toBeNull();
});

test('planStraightCells plans open straight rays and skips complex terrain', () => {
  const board = rowBoard(4, 3).definition;
  const start = present(
    startNumberlinkDrawing(board, { paths: [] }, { x: 0, y: 0 }),
    'start'
  );
  const open = planStraightCells(board, { paths: [] }, start);
  expect(open).toContain(0);
  expect(open).toContain(1);
  expect(open).toContain(2);
  expect(open).not.toContain(3);

  const occupied: NumberlinkState = {
    paths: [
      {
        pairId: 'row-1',
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
          { x: 1, y: 0 },
        ],
      },
    ],
  };
  expect(planStraightCells(board, occupied, start)).toEqual([0]);

  const wrapped = boardOf('NL1:A1A/3/B1B;wrap=x');
  const wrapStart = present(
    startNumberlinkDrawing(wrapped, { paths: [] }, { x: 0, y: 0 }),
    'wrapStart'
  );
  expect(planStraightCells(wrapped, { paths: [] }, wrapStart)).toEqual([]);
});

test('planStraightCells stops before cells that trigger forced auto-finish', () => {
  const deadEnd = boardOf('NL1:A1AB/CD2/1C2/D2B');
  const deadEndStart = present(
    startNumberlinkDrawing(deadEnd, { paths: [] }, { x: 0, y: 0 }),
    'deadEndStart'
  );
  expect(planStraightCells(deadEnd, { paths: [] }, deadEndStart)).toEqual([0]);

  const board = rowBoard(4, 3).definition;
  const almostDone: NumberlinkState = {
    paths: [
      { pairId: 'row-1', cells: [0, 1, 2, 3].map((x) => ({ x, y: 1 })) },
      { pairId: 'row-2', cells: [0, 1, 2, 3].map((x) => ({ x, y: 2 })) },
    ],
  };
  const start = present(
    startNumberlinkDrawing(board, almostDone, { x: 0, y: 0 }),
    'start'
  );
  expect(planStraightCells(board, almostDone, start)).toEqual([0, 1]);
});

test('bridging works on hex and wrapped boards', () => {
  const hex = boardOf('NL1:A3/4/3A/4;hex=1');
  const hexStart = present(
    startNumberlinkDrawing(hex, { paths: [] }, { x: 0, y: 0 }),
    'hexStart'
  );
  const hexJump = extendNumberlinkDrawing(hex, hexStart, { x: 2, y: 1 });
  expect(hexJump.outcome).toBe('extended');
  expect(applyNumberlinkAction(hex, { paths: [] }, hexJump.drawing).valid).toBe(
    true
  );

  const wrapped = boardOf('NL1:A3/4/4/3A;wrap=xy');
  const wrapStart = present(
    startNumberlinkDrawing(wrapped, { paths: [] }, { x: 0, y: 0 }),
    'wrapStart'
  );
  const wrapJump = extendNumberlinkDrawing(wrapped, wrapStart, { x: 3, y: 3 });
  expect(wrapJump.outcome).toBe('extended');
  expect(
    applyNumberlinkAction(wrapped, { paths: [] }, wrapJump.drawing).valid
  ).toBe(true);

  const hexWrap = boardOf('NL1:A3/4/4/3A;hex=1;wrap=xy');
  const hwStart = present(
    startNumberlinkDrawing(hexWrap, { paths: [] }, { x: 0, y: 0 }),
    'hwStart'
  );
  expect(
    extendNumberlinkDrawing(hexWrap, hwStart, { x: 2, y: 1 }).outcome
  ).toBe('extended');
});

test('bridging respects bridges and portals', () => {
  const bridged = boardOf('NL1:1A1/B1B/1A1;bridge=B2;holes=A1,C1,A3,C3');
  const bState: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
          { x: 2, y: 1 },
        ],
      },
    ],
  };
  const aStart = present(
    startNumberlinkDrawing(bridged, bState, { x: 1, y: 0 }),
    'aStart'
  );
  const aJump = extendNumberlinkDrawing(
    bridged,
    aStart,
    { x: 1, y: 2 },
    bState
  );
  expect(aJump.outcome).toBe('extended');

  const bridgedOpen = boardOf('NL1:A2B/4/B2A;bridge=B2');
  const boState: NumberlinkState = {
    paths: [
      {
        pairId: 'B',
        cells: [
          { x: 0, y: 2 },
          { x: 0, y: 1 },
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 3, y: 0 },
        ],
      },
    ],
  };
  const boStart = present(
    startNumberlinkDrawing(bridgedOpen, boState, { x: 0, y: 0 }),
    'boStart'
  );
  const boStep = extendNumberlinkDrawing(
    bridgedOpen,
    boStart,
    { x: 1, y: 0 },
    boState
  ).drawing;
  expect(
    extendNumberlinkDrawing(bridgedOpen, boStep, { x: 2, y: 2 }, boState)
      .outcome
  ).toBe('extended');
});

test('bridging respects portals', () => {
  const portaled = boardOf(
    'NL1:A2B/4/B2A;teleport=B1,C3;walls=A1-B1,C1-C2,D1-D2,C2-C3'
  );
  const pStart = present(
    startNumberlinkDrawing(portaled, { paths: [] }, { x: 3, y: 0 }),
    'pStart'
  );
  const pJump = extendNumberlinkDrawing(portaled, pStart, { x: 2, y: 2 });
  expect(pJump.outcome).toBe('extended');
  expect(
    applyNumberlinkAction(portaled, { paths: [] }, pJump.drawing).valid
  ).toBe(true);
});

test('bridging respects locks, hard-blocked targets, and distance bounds', () => {
  const locked = boardOf('NL1:A3A/B3B;gate=B1:w;lock=B@B2,B@C2,B@D2');
  const lStart = present(
    startNumberlinkDrawing(locked, { paths: [] }, { x: 4, y: 0 }),
    'lStart'
  );
  expect(extendNumberlinkDrawing(locked, lStart, { x: 1, y: 1 }).outcome).toBe(
    'blocked'
  );
  expect(extendNumberlinkDrawing(locked, lStart, { x: 0, y: 1 }).outcome).toBe(
    'blocked'
  );
  expect(extendNumberlinkDrawing(locked, lStart, { x: 2, y: 0 }).outcome).toBe(
    'extended'
  );
  const lDiagonal = extendNumberlinkDrawing(locked, lStart, { x: 0, y: 0 });
  expect(lDiagonal.outcome).toBe('extended');

  const lockDetour = boardOf('NL1:A1A/3/B1B;lock=B@B1,B@B2');
  const ldStart = present(
    startNumberlinkDrawing(lockDetour, { paths: [] }, { x: 0, y: 0 }),
    'ldStart'
  );
  const ldMove = extendNumberlinkDrawing(lockDetour, ldStart, { x: 2, y: 1 });
  expect(ldMove.outcome).toBe('unchanged');

  const farBoard = rowBoard(20, 20).definition;
  const farStart = present(
    startNumberlinkDrawing(farBoard, { paths: [] }, { x: 0, y: 0 }),
    'farStart'
  );
  expect(
    extendNumberlinkDrawing(farBoard, farStart, { x: 18, y: 18 }).outcome
  ).toBe('unchanged');
});
