import { expect, test } from 'bun:test';
import { crossroads } from '@libs/numberlink-shared-ts/numberlink-crossroads';
import { checkNumberlinkPaths } from '@libs/numberlink-shared-ts/numberlink-path-check';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { numberlinkReview } from '@libs/numberlink-shared-ts/numberlink-replay';
import { validateNumberlinkState } from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  NumberlinkDefinition,
  NumberlinkPath,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { TWO_ROWS, TWO_ROWS_SOLUTION } from './numberlink-fixtures';

function check(
  definition: string,
  pairId: string,
  width: number,
  ...indices: number[]
) {
  const cells = indices.map((index) => ({
    x: index % width,
    y: Math.floor(index / width),
  }));
  const review = numberlinkReview(
    definition,
    JSON.stringify({ paths: [{ pairId, cells }] })
  );
  if (review?.kind !== 'check') throw new Error('Expected an incomplete board');
  return checkNumberlinkPaths(review.definition, review.state);
}

test('an unfinished path cuts off another pair until the player backs up', () => {
  const board = 'NL1:A2AB/C2C1/2BD1/1D3/5';
  expect(check(board, 'B', 5, 12, 7, 2)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '2',
  });
  expect(check(board, 'B', 5, 12, 7)).toEqual({ kind: 'clear' });
  expect(check(board, 'C', 5, 5, 6, 1, 2, 7, 8)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '3',
  });
});

test('a trapped tip cannot walk back over its own path or another endpoint', () => {
  const board = JSON.stringify(TWO_ROWS);
  expect(check(board, 'first', 3, 0, 1, 4)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '1',
  });
  expect(check(board, 'first', 3, 2, 1, 4)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '1',
  });
  expect(check(board, 'first', 3, 2, 1)).toEqual({ kind: 'clear' });
});

test('the check distinguishes incomplete coverage and complete play and skips empty states', () => {
  expect(
    checkNumberlinkPaths({ ...TWO_ROWS, height: 3 }, TWO_ROWS_SOLUTION)
  ).toEqual({ kind: 'coverage' });
  expect(checkNumberlinkPaths(TWO_ROWS, TWO_ROWS_SOLUTION)).toEqual({
    kind: 'complete',
  });
  const definition = JSON.stringify(TWO_ROWS);
  expect(numberlinkReview(definition, '{"paths":[]}')).toBeNull();
  expect(numberlinkReview(definition, 'bad')).toBeNull();
  expect(
    numberlinkReview(definition, JSON.stringify(TWO_ROWS_SOLUTION))?.kind
  ).toBe('solution');
});

function checkPrefixes(
  board: NumberlinkDefinition,
  paths: readonly NumberlinkPath[]
) {
  const done: NumberlinkPath[] = [];
  for (const path of paths) {
    for (let count = 1; count <= path.cells.length; count++) {
      const prefix = { pairId: path.pairId, cells: path.cells.slice(0, count) };
      const state = { paths: [...done, prefix] };
      const validated = validateNumberlinkState(board, state);
      if (!validated.valid) {
        expect(validated.issues.map((issue) => issue.code)).toEqual([
          'missing_exit',
        ]);
        continue;
      }
      expect(checkNumberlinkPaths(board, validated.value).kind).not.toBe(
        'blocked'
      );
    }
    done.push(path);
  }
}

test('every legal prefix of the terrain solutions stays reachable in both directions', () => {
  for (const puzzle of crossroads.puzzles) {
    let state = '{"paths":[]}';
    for (const action of puzzle.witness) {
      const result = numberlinkPuzzleContent.rules.apply(
        puzzle.definition,
        state,
        action
      );
      if (!result.accepted) throw new Error(puzzle.title);
      state = result.state;
    }
    const review = numberlinkReview(puzzle.definition, state);
    if (review?.kind !== 'solution') throw new Error(puzzle.title);
    const { definition, frame, length } = review.replay;
    const paths = frame(length).state.paths;
    checkPrefixes(definition, paths);
    checkPrefixes(
      definition,
      paths
        .toReversed()
        .map((path) => ({ ...path, cells: path.cells.toReversed() }))
    );
  }
});
