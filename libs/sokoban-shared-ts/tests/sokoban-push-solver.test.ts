import { expect, test } from 'bun:test';
import {
  applySokobanMove,
  decodeSokobanAction,
  sokobanComplete,
} from '@libs/sokoban-shared-ts/sokoban-position';
import { solveSokobanByPushes } from '@libs/sokoban-shared-ts/sokoban-push-solver';
import { sokobanSeedPacks } from '@libs/sokoban-shared-ts/sokoban-seed-packs';
import type { SokobanBoard } from '@libs/sokoban-shared-ts/sokoban-types';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import {
  boardOf,
  definitionBoard,
  enumeratePositions,
  pulledBoardArb,
  puzzleBoardArb,
  startOf,
} from './sokoban-fixtures';

const ROOM_TO_FINISH = 100_000;

const weights = fc.constantFrom(undefined, 1, 2, 3, 5);

function optionsFor(weight: number | undefined, maxExpansions: number) {
  return weight === undefined ? { maxExpansions } : { maxExpansions, weight };
}

function playOut(board: SokobanBoard, moves: string) {
  let position = startOf(board);
  for (const letter of moves) {
    const direction = decodeSokobanAction(letter);
    if (!direction.valid) throw new Error(`not a move: ${letter}`);
    const next = applySokobanMove(board, position, direction.value);
    if (!next.valid) throw new Error(`refused: ${letter} of ${moves}`);
    position = next.value;
  }
  return {
    complete: sokobanComplete(board, position),
    pushes: position.pushes,
  };
}

test('with room to finish, the push solver wins exactly the boards that can be won', () => {
  assertProperty(
    'push solver agrees with exhaustive enumeration',
    fc.property(
      puzzleBoardArb({ maxWidth: 5, maxHeight: 4, maxCrates: 2 }),
      weights,
      (board, weight) => {
        const result = solveSokobanByPushes(
          board,
          optionsFor(weight, ROOM_TO_FINISH)
        );
        const { fewestMoves } = enumeratePositions(board);
        expect(result.status).toBe(
          fewestMoves === null ? 'unsolved' : 'solved'
        );
        if (result.status !== 'solved') return;
        expect(playOut(board, result.moves)).toEqual({
          complete: true,
          pushes: result.pushes,
        });
      }
    ),
    { numRuns: 200 }
  );
});

test('every board pulled back from completion is won with moves that play out', () => {
  assertProperty(
    'known solvable boards',
    fc.property(pulledBoardArb(), weights, ({ board }, weight) => {
      const result = solveSokobanByPushes(
        board,
        optionsFor(weight, ROOM_TO_FINISH)
      );
      if (result.status !== 'solved') throw new Error('unsolved');
      expect(playOut(board, result.moves)).toEqual({
        complete: true,
        pushes: result.pushes,
      });
    })
  );
});

const LONG_SEARCHES = [
  { id: 'sokoban-dispatch-12', expansions: 1_768, pushes: 24, moves: 85 },
  {
    id: 'sokoban-boxoban-unfiltered-2-13',
    expansions: 881,
    pushes: 12,
    moves: 80,
  },
  {
    id: 'sokoban-boxoban-unfiltered-2-13',
    weight: 3,
    expansions: 118,
    pushes: 14,
    moves: 55,
  },
];

test('a search of thousands of positions keeps its order as it grows', () => {
  const puzzles = sokobanSeedPacks.flatMap((pack) => pack.puzzles);
  for (const { id, weight, expansions, pushes, moves } of LONG_SEARCHES) {
    const puzzle = present(
      puzzles.find((entry) => entry.id === id),
      id
    );
    const board = definitionBoard(puzzle.definition);
    expect(
      solveSokobanByPushes(board, optionsFor(weight, expansions - 1))
    ).toEqual({ status: 'unsolved' });
    const solved = solveSokobanByPushes(board, optionsFor(weight, expansions));
    if (solved.status !== 'solved') throw new Error(`${id} was not solved`);
    expect(solved.pushes).toBe(pushes);
    expect(solved.moves).toHaveLength(moves);
    expect(playOut(board, solved.moves)).toEqual({ complete: true, pushes });
  }
});

test('a finished board needs no moves, and a crate without a goal of its own is never won', () => {
  expect(solveSokobanByPushes(boardOf('@**'), { maxExpansions: 1 })).toEqual({
    status: 'solved',
    moves: '',
    pushes: 0,
  });
  expect(solveSokobanByPushes(boardOf(' $.'), { maxExpansions: 100 })).toEqual({
    status: 'unsolved',
  });
  expect(
    solveSokobanByPushes(
      boardOf('#######', '#     #', '# $@$.#', '#    .#', '#######'),
      { maxExpansions: 1_000 }
    ).status
  ).toBe('solved');
  expect(
    solveSokobanByPushes(
      boardOf('########', '#$ @$ .#', '#     .#', '########'),
      { maxExpansions: 1_000 }
    )
  ).toEqual({ status: 'unsolved' });
});

test('a state reached again by fewer pushes is searched again, so the best number of pushes is exact', () => {
  const board = boardOf(' . ~~', ' $ $ ', '~+   ', '     ');
  expect(
    solveSokobanByPushes(board, { maxExpansions: ROOM_TO_FINISH, weight: 1 })
  ).toMatchObject({ status: 'solved', pushes: 6 });
});
