import { expect, test } from 'bun:test';
import {
  analyzeSokobanDeadlock,
  computeDeadSquares,
} from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import { reviewSokobanDeadlock } from '../src/sokoban-cues';
import { validateSokobanDefinition } from '../src/sokoban-definition';
import {
  applySokobanMove,
  decodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from '../src/sokoban-position';
import { checkSokobanBoardSolvability } from '../src/sokoban-puzzle-packs';
import { boardFromRows } from '../src/sokoban-rows';
import { sokobanWarehousePacks } from '../src/sokoban-seed-packs';
import { sokobanStarterPack } from '../src/sokoban-starter-pack';
import type { SokobanBoard } from '../src/sokoban-types';

function mustBoard(rows: readonly string[]): SokobanBoard {
  const parsed = boardFromRows(rows);
  if (!parsed.valid) throw new Error('Invalid test board');
  return parsed.value;
}

test('detects corner deadlock when a crate is pushed into a non-goal corner', () => {
  const board = mustBoard(['######', '# $@.#', '#    #', '######']);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  expect(analyzeSokobanDeadlock(board, start.value).deadlocked).toBe(false);

  const pushed = applySokobanMove(board, start.value, 'left');
  if (!pushed.valid) throw new Error('Push should succeed');
  const report = analyzeSokobanDeadlock(board, pushed.value);
  expect(report.deadlocked).toBe(true);
  expect(report.kind).toBe('corner');
  expect(report.crates).toEqual([
    { crateIndex: 0, cell: { x: 1, y: 1 }, kind: 'corner' },
  ]);
});

test('recovery names the observed push only for verified consecutive positions', () => {
  const board = mustBoard(['######', '# $@.#', '#    #', '######']);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  const initial = reviewSokobanDeadlock(board, start.value);
  const pushed = applySokobanMove(board, start.value, 'left');
  if (!pushed.valid) throw new Error('Invalid push');
  const trapped = reviewSokobanDeadlock(board, pushed.value, initial);
  expect(trapped.push).toEqual({ move: 1, from: 'C2', to: 'B2' });
  expect(reviewSokobanDeadlock(board, pushed.value).push).toBeNull();
  expect(
    reviewSokobanDeadlock({ ...board }, pushed.value, initial).push
  ).toBeNull();
  expect(
    reviewSokobanDeadlock(board, { ...pushed.value, moves: 3 }, initial).push
  ).toBeNull();
  expect(
    reviewSokobanDeadlock(
      board,
      { ...pushed.value, worker: { x: 3, y: 2 } },
      initial
    ).push
  ).toBeNull();
  const restored = reviewSokobanDeadlock(board, start.value, trapped);
  expect(restored.push).toBeNull();
  expect(restored.report.deadlocked).toBe(false);
});

test('detects wall-trap deadlock when a crate sits along a wall with no goals', () => {
  const board = mustBoard([
    '#######',
    '#  $  #',
    '#  @  #',
    '#  .  #',
    '#######',
  ]);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  const report = analyzeSokobanDeadlock(board, start.value);
  expect(report.deadlocked).toBe(true);
  expect(report.kind).toBe('wall-trap');
});

test('detects 2x2 and wall-adjacent freeze deadlocks', () => {
  const wallPair = mustBoard([
    '########',
    '#  $$ .#',
    '#   @ .#',
    '#      #',
    '########',
  ]);
  const startWall = initialSokobanPosition(wallPair);
  if (!startWall.valid) throw new Error('Invalid start');
  const wallReport = analyzeSokobanDeadlock(wallPair, startWall.value);
  expect(wallReport.deadlocked).toBe(true);
  expect(wallReport.kind).toBe('freeze');
  expect(wallReport.crates).toHaveLength(2);

  const quadBlock = mustBoard([
    '########',
    '#     .#',
    '#  $$ .#',
    '#  $$ .#',
    '# @   .#',
    '########',
  ]);
  const startQuad = initialSokobanPosition(quadBlock);
  if (!startQuad.valid) throw new Error('Invalid start');
  const quadReport = analyzeSokobanDeadlock(quadBlock, startQuad.value);
  expect(quadReport.deadlocked).toBe(true);
  expect(quadReport.kind).toBe('freeze');
  expect(quadReport.crates).toHaveLength(4);
});

test('does not flag free adjacent crates or settled corner crates as deadlocked', () => {
  const freePair = mustBoard([
    '########',
    '#      #',
    '#  $$ .#',
    '#  @  .#',
    '#      #',
    '########',
  ]);
  const startFree = initialSokobanPosition(freePair);
  if (!startFree.valid) throw new Error('Invalid start');
  expect(analyzeSokobanDeadlock(freePair, startFree.value).deadlocked).toBe(
    false
  );

  const settledCorner = mustBoard([
    '######',
    '#*  .#',
    '# @$ #',
    '#    #',
    '######',
  ]);
  const startSettled = initialSokobanPosition(settledCorner);
  if (!startSettled.valid) throw new Error('Invalid start');
  expect(
    analyzeSokobanDeadlock(settledCorner, startSettled.value).deadlocked
  ).toBe(false);
});

test('an adjacent pair against a wall freezes before checking for a goal conflict', () => {
  const board = mustBoard([
    '########',
    '#  @  .#',
    '#  #   #',
    '# $$ . #',
    '########',
  ]);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  const report = analyzeSokobanDeadlock(board, start.value);
  expect(report.deadlocked).toBe(true);
  expect(report.kind).toBe('freeze');

  const deadSquares = computeDeadSquares(board);
  expect(deadSquares[1 * board.width + 1]).toBe(true);
});

test('a push onto the only goal on an edge strands just the other crate on that edge', () => {
  const board = mustBoard([' +$.~', ' $   ', ' . $ ']);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  const initial = reviewSokobanDeadlock(board, start.value);
  expect(initial.report.deadlocked).toBe(false);

  const pushed = applySokobanMove(board, start.value, 'down');
  if (!pushed.valid) throw new Error('Invalid push');
  const stuck = reviewSokobanDeadlock(board, pushed.value, initial);
  expect(stuck.push).toEqual({ move: 1, from: 'B2', to: 'B3' });
  expect(stuck.report).toEqual({
    deadlocked: true,
    kind: 'goal-conflict',
    crates: [{ crateIndex: 2, cell: { x: 3, y: 2 }, kind: 'goal-conflict' }],
  });
});

test('both edges can run short of goals while a middle crate still has other choices', () => {
  const board = mustBoard([' $ $ .', '      ', '...@$ ', '      ', ' $ $ .']);
  const start = initialSokobanPosition(board);
  if (!start.valid) throw new Error('Invalid start');
  const { worker, crates } = start.value;
  for (const index of crates.keys()) {
    const order = [...crates.slice(index), ...crates.slice(0, index)];
    const report = analyzeSokobanDeadlock(board, { worker, crates: order });
    expect(report.kind).toBe('goal-conflict');
    expect(report.crates.map((entry) => entry.cell)).toEqual(
      order.filter((crate) => crate.y !== 2)
    );
  }
});

test('zero false positives along winning solution paths of starter and first warehouse packs', () => {
  const sample = [
    ...sokobanStarterPack.puzzles,
    ...(sokobanWarehousePacks[0]?.puzzles ?? []),
    ...(sokobanWarehousePacks[1]?.puzzles ?? []),
  ];
  for (const puzzle of sample) {
    const decoded = validateSokobanDefinition(puzzle.definition);
    if (!decoded.valid) throw new Error(puzzle.id);
    const start = initialSokobanPosition(decoded.value);
    if (!start.valid) throw new Error(puzzle.id);
    let pos = start.value;
    let review = reviewSokobanDeadlock(decoded.value, pos);
    expect(analyzeSokobanDeadlock(decoded.value, pos).deadlocked).toBe(false);
    for (const action of puzzle.witness) {
      const dir = decodeSokobanAction(action);
      if (!dir.valid) throw new Error(puzzle.id);
      const next = applySokobanMove(decoded.value, pos, dir.value);
      if (!next.valid) throw new Error(puzzle.id);
      pos = next.value;
      review = reviewSokobanDeadlock(decoded.value, pos, review);
      expect(review.push).toBeNull();
      expect(review.report.deadlocked).toBe(false);
      expect(analyzeSokobanDeadlock(decoded.value, pos).deadlocked).toBe(false);
    }
    expect(sokobanComplete(decoded.value, pos)).toBe(true);
  }
});

test('editor solvability checker classifies solvable, deadlocked, unsolvable and incomplete boards', () => {
  const solvable = mustBoard([
    '######',
    '#    #',
    '#@$ .#',
    '#    #',
    '######',
  ]);
  const solvableResult = checkSokobanBoardSolvability(solvable);
  expect(solvableResult.status).toBe('solvable');
  if (solvableResult.status === 'solvable') {
    expect(solvableResult.optimalMoves).toBe(2);
    expect(solvableResult.pushes).toBe(2);
  }

  const deadlocked = mustBoard(['######', '#$  .#', '#  @ #', '######']);
  const deadlockedResult = checkSokobanBoardSolvability(deadlocked);
  expect(deadlockedResult.status).toBe('unsolvable');
  if (deadlockedResult.status === 'unsolvable') {
    expect(deadlockedResult.deadlock?.kind).toBe('corner');
  }

  const blocked = mustBoard(['#######', '#@ #$ #', '#  # .#', '#######']);
  expect(checkSokobanBoardSolvability(blocked).status).toBe('unsolvable');

  const incomplete = mustBoard(['#####', '# @ #', '#####']);
  expect(checkSokobanBoardSolvability(incomplete).status).toBe('incomplete');
});

test('editor solvability pairs moves and pushes from the same solution', () => {
  const weightedSuboptimal = mustBoard(['    ~', '  $ .', '.  $@', '   ~ ']);
  expect(checkSokobanBoardSolvability(weightedSuboptimal)).toEqual({
    status: 'solvable',
    optimalMoves: 6,
    moves: 6,
    pushes: 5,
  });

  const fallbackSolved = mustBoard(['#####', '#@$.#', '#####']);
  expect(
    checkSokobanBoardSolvability(fallbackSolved, { maxExpansions: 1 })
  ).toEqual({
    status: 'solvable',
    optimalMoves: 1,
    moves: 1,
    pushes: 1,
  });

  const manyCrates = mustBoard(['###########', '#@$.******#', '###########']);
  expect(checkSokobanBoardSolvability(manyCrates)).toEqual({
    status: 'solvable',
    optimalMoves: null,
    moves: 1,
    pushes: 1,
  });
});
