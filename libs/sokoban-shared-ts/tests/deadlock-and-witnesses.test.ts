import { expect, test } from 'bun:test';
import {
  sokobanBoxobanPacks,
  sokobanWarehousePacks,
} from '@libs/sokoban-shared-ts/sokoban-catalog';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  applySokobanMove,
  decodeSokobanAction,
  initialSokobanPosition,
} from '@libs/sokoban-shared-ts/sokoban-position';
import { detectSokobanDeadlock } from '@libs/sokoban-shared-ts/sokoban-push-solver';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanStarterPack } from '@libs/sokoban-shared-ts/sokoban-starter-pack';
import type { BundledPuzzle } from '@pkgs/turn-game-shared-ts/puzzle-content';

function replayAndCheckDeadlock(puzzle: BundledPuzzle): void {
  const board = decodeSokobanBoard(puzzle.definition);
  if (!board.valid) throw new Error(puzzle.id);
  const start = initialSokobanPosition(board.value);
  if (!start.valid) throw new Error(puzzle.id);
  expect(detectSokobanDeadlock(board.value, start.value)).toEqual({
    deadlocked: false,
    reason: null,
  });
  let current = start.value;
  for (const action of puzzle.witness ?? []) {
    const dir = decodeSokobanAction(action);
    if (!dir.valid) throw new Error(puzzle.id);
    const next = applySokobanMove(board.value, current, dir.value);
    if (!next.valid) throw new Error(puzzle.id);
    current = next.value;
    expect(detectSokobanDeadlock(board.value, current)).toEqual({
      deadlocked: false,
      reason: null,
    });
  }
}

test('detects static dead squares, frozen 2x2 crate blocks, and unreachable goal matchings', () => {
  const cornerBoard = decodeSokobanBoard(
    JSON.stringify({
      format: 1,
      rows: ['######', '# $@.#', '#    #', '######'],
    })
  );
  if (!cornerBoard.valid) throw new Error('Invalid corner board');
  expect(detectSokobanDeadlock(cornerBoard.value, cornerBoard.value)).toEqual({
    deadlocked: false,
    reason: null,
  });
  expect(
    detectSokobanDeadlock(cornerBoard.value, {
      crates: [{ x: 1, y: 1 }],
    })
  ).toEqual({ deadlocked: true, reason: 'dead-square' });

  const frozenBoard = decodeSokobanBoard(
    JSON.stringify({
      format: 1,
      rows: ['######', '#.$$@#', '# $$ #', '# .  #', '######'],
    })
  );
  if (!frozenBoard.valid) throw new Error('Invalid frozen board');
  expect(
    detectSokobanDeadlock(frozenBoard.value, {
      crates: [
        { x: 2, y: 1 },
        { x: 3, y: 1 },
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
    })
  ).toEqual({ deadlocked: true, reason: 'frozen-block' });

  const mismatchBoard = decodeSokobanBoard(
    JSON.stringify({
      format: 1,
      rows: [
        '#######',
        '# .   #',
        '#     #',
        '#  @  #',
        '#######',
        '#  .  #',
        '#######',
      ],
    })
  );
  if (!mismatchBoard.valid) throw new Error('Invalid mismatch board');
  expect(
    detectSokobanDeadlock(mismatchBoard.value, {
      crates: [
        { x: 2, y: 2 },
        { x: 4, y: 2 },
      ],
    })
  ).toEqual({ deadlocked: true, reason: 'unreachable-goal' });
});

test('reports zero false-positive deadlocks along starter, warehouse, and boxoban witnesses', () => {
  const sample = [
    ...sokobanStarterPack.puzzles,
    ...sokobanWarehousePacks.flatMap((pack) => pack.puzzles.slice(0, 3)),
    ...sokobanBoxobanPacks.flatMap((pack) => pack.puzzles.slice(0, 2)),
  ];
  for (const puzzle of sample) replayAndCheckDeadlock(puzzle);
});

test('bundled witnesses and par move/push targets cover warehouse and boxoban packs', () => {
  const sample = [
    ...sokobanStarterPack.puzzles.slice(0, 2),
    ...sokobanWarehousePacks.slice(0, 2).flatMap((p) => p.puzzles.slice(0, 2)),
    ...sokobanBoxobanPacks.slice(0, 2).flatMap((p) => p.puzzles.slice(0, 2)),
  ];
  for (const puzzle of sample) {
    const start = sokobanPuzzleContent.rules.initial(puzzle.definition);
    if (!start.accepted) throw new Error(puzzle.id);
    const stats = sokobanPuzzleContent.statistics?.(
      puzzle.definition,
      start.state
    );
    expect(stats?.['moves']).toBe(0);
    expect(stats?.['pushes']).toBe(0);
    expect(stats?.['parMoves']).toBe(puzzle.witness?.length);
    expect(stats?.['parPushes']).toBeGreaterThan(0);

    let state = start.state;
    for (
      let i = 0;
      i < (puzzle.witness?.length ?? 0) &&
      !sokobanPuzzleContent.rules.complete(puzzle.definition, state);
      i += 1
    ) {
      const action = sokobanPuzzleContent.hint?.(puzzle.definition, state);
      expect(action).toBe(puzzle.witness?.[i]);
      const next = sokobanPuzzleContent.rules.apply(
        puzzle.definition,
        state,
        action ?? ''
      );
      if (!next.accepted) throw new Error(puzzle.id);
      state = next.state;
    }
    expect(sokobanPuzzleContent.rules.complete(puzzle.definition, state)).toBe(
      true
    );
  }
});
