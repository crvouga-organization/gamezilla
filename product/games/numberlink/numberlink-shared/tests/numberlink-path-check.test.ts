import { expect, test } from 'bun:test';
import { crossroads } from '@product/numberlink-shared/numberlink-crossroads';
import {
  checkNumberlinkGaps,
  checkNumberlinkPaths,
} from '@product/numberlink-shared/numberlink-path-check';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { numberlinkReview } from '@product/numberlink-shared/numberlink-replay';
import {
  routePacks,
  signals,
} from '@product/numberlink-shared/numberlink-routes';
import { validateNumberlinkState } from '@product/numberlink-shared/numberlink-state';
import type {
  NumberlinkDefinition,
  NumberlinkPath,
} from '@product/numberlink-shared/numberlink-types';
import { TWO_ROWS, TWO_ROWS_SOLUTION } from './numberlink-fixtures';

function path(pairId: string, width: number, ...indices: number[]) {
  const cells = indices.map((index) => ({
    x: index % width,
    y: Math.floor(index / width),
  }));
  return { pairId, cells };
}

function checkPaths(definition: string, ...paths: NumberlinkPath[]) {
  const review = numberlinkReview(definition, JSON.stringify({ paths }));
  if (review?.kind !== 'check') throw new Error('Expected an incomplete board');
  return checkNumberlinkPaths(review.definition, review.state);
}

function gaps(definition: string, ...paths: NumberlinkPath[]) {
  const review = numberlinkReview(definition, JSON.stringify({ paths }));
  if (review?.kind !== 'check') throw new Error('Expected an incomplete board');
  const before = JSON.stringify(review.state);
  const result = checkNumberlinkGaps(review.definition, review.state);
  expect(JSON.stringify(review.state)).toBe(before);
  return result;
}

test('coverage checks preserve a reversed alternate path and report a single verified redraw', () => {
  const board = 'NL1:A1A/3/3/B1B';
  expect(gaps(board, path('A', 3, 2, 1, 0), path('B', 3, 11, 10, 9))).toEqual({
    kind: 'gap',
    cell: 'A2',
    cellIndex: 3,
    bridge: false,
    remaining: 6,
    redraw: { label: '1', from: 'A1', to: 'C1' },
  });
  expect(gaps(board, path('A', 3, 2, 1, 0))).toBeNull();
  expect(checkNumberlinkGaps(TWO_ROWS, TWO_ROWS_SOLUTION)).toBeNull();
});

test('a hole is never a gap, and an unverified redraw is never prescribed', () => {
  expect(
    gaps('NL1:A1A/B1B/3;holes=A3', path('A', 3, 0, 1, 2), path('B', 3, 3, 4, 5))
  ).toMatchObject({
    cell: 'B3',
    cellIndex: 7,
    remaining: 2,
    redraw: { label: '2', from: 'A2', to: 'C2' },
  });
  expect(
    checkNumberlinkGaps({ ...TWO_ROWS, height: 3 }, TWO_ROWS_SOLUTION)
  ).toMatchObject({
    cell: 'A3',
    remaining: 3,
    redraw: null,
  });
});

test('the restart coordinate follows the verified route through a westbound gate', () => {
  const result = gaps(
    'NL1:A1A/3/3/B1B;gate=B3:w',
    path('A', 3, 0, 1, 2),
    path('B', 3, 9, 10, 11)
  );
  expect(result?.redraw).toEqual({ label: '1', from: 'C1', to: 'A1' });
});

test('a partly used bridge still needs each open lane, including both hex diagonals', () => {
  for (const hex of [false, true]) {
    const board = 'NL1:A1A/B1B/C1C;bridge=B2' + (hex ? ';hex=1' : '');
    expect(
      gaps(
        board,
        path('A', 3, 0, 1, 2),
        path('B', 3, 3, 4, 5),
        path('C', 3, 6, 7, 8)
      )
    ).toEqual({
      kind: 'gap',
      cell: 'B2',
      cellIndex: 4,
      bridge: true,
      remaining: hex ? 2 : 1,
      redraw: null,
    });
  }
});

function check(
  definition: string,
  pairId: string,
  width: number,
  ...indices: number[]
) {
  return checkPaths(definition, path(pairId, width, ...indices));
}

test('Westbound leaves pair 1 open from the right when only path 3 is drawn', () => {
  const puzzle = signals.puzzles[0];
  if (!puzzle) throw Error('Missing Westbound');
  expect(check(puzzle.definition, 'C', 4, 8, 4, 5, 9, 13, 12)).toEqual({
    kind: 'clear',
  });
});

test('a started path must continue in its drawn direction through gates', () => {
  expect(check('NL1:A1A/B1B;gate=B1:w', 'A', 3, 0)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '1',
  });
});

test('routes respect waypoint ownership, order and required visits', () => {
  for (const locks of ['B@C1', 'A@C1,A@B1,A@D1', 'A@C2']) {
    const board = 'NL1:A3A/B3B;walls=B1-B2,C1-C2,D1-D2;lock=' + locks;
    expect(check(board, 'B', 5, 5, 6)).toMatchObject({
      kind: 'blocked',
      pair: '1',
    });
  }
});

test('Under the city cannot route pair 3 across both lanes of the same bridge', () => {
  const board = crossroads.puzzles[6]?.definition ?? '';
  const trapped = path('C', 5, 8, 13);
  const other = path('A', 5, 0, 5, 6);
  const expected = { kind: 'blocked', pair: '3', redraw: '3' } as const;
  expect(checkPaths(board, trapped)).toEqual(expected);
  expect(checkPaths(board, other, trapped)).toEqual(expected);
  expect(checkPaths(board, other)).toEqual({ kind: 'clear' });
});

test('a route cannot enter the same portal twice from opposite ends', () => {
  const board = 'NL1:A2/3/A2;teleport=C1,B3';
  expect(check(board, 'A', 3, 0, 3, 4, 5, 8)).toEqual({
    kind: 'blocked',
    pair: '1',
    redraw: '1',
  });
  expect(check(board, 'A', 3, 0, 1, 2, 7, 8)).toEqual({ kind: 'clear' });
});

test('a dense network of bridges stops the check without guessing', () => {
  const board = {
    format: 1,
    width: 20,
    height: 20,
    coverage: 'all',
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 19, y: 19 },
        ],
      },
    ],
    bridges: Array.from({ length: 81 }, (_, i) => ({
      x: 1 + 2 * (i % 9),
      y: 1 + 2 * Math.floor(i / 9),
    })).slice(1),
  };
  const definition = JSON.stringify(board);
  expect(check(definition, 'A', 20, 0, 1)).toEqual({ kind: 'inconclusive' });
  expect(check(definition, 'A', 20, 0, 1, 2, 22, 42, 41, 40, 20, 21)).toEqual({
    kind: 'blocked',
    pair: '1',
  });
});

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
      expect(['clear', 'complete']).toContain(
        checkNumberlinkPaths(board, validated.value).kind
      );
    }
    done.push(path);
  }
}

test('legal terrain solution prefixes stay reachable in either path order', () => {
  for (const puzzle of [crossroads, ...routePacks].flatMap(
    (pack) => pack.puzzles
  )) {
    let state = '{"paths":[]}';
    for (const action of puzzle.witness) {
      const result = numberlinkPuzzlePacks.rules.apply(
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
      definition.gates?.length
        ? paths.toReversed()
        : paths
            .toReversed()
            .map((path) => ({ ...path, cells: path.cells.toReversed() }))
    );
  }
});
