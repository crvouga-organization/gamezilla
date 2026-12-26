import { expect, test } from 'bun:test';
import { decodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import {
  canGenerate,
  generateNumberlink,
} from '@product/numberlink-shared/numberlink-generate';
import { formatNumberlinkNotation } from '@product/numberlink-shared/numberlink-notation';
import { notationOfDefinition } from '@product/numberlink-shared/numberlink-notation-definition';
import { numberlinkPuzzleContent as content } from '@product/numberlink-shared/numberlink-puzzle-content';
import {
  routePacks,
  signals,
} from '@product/numberlink-shared/numberlink-routes';
import { solveNumberlink } from '@product/numberlink-shared/numberlink-solver';
import { numberlinkComplete } from '@product/numberlink-shared/numberlink-state';

const initial = '{"paths":[]}';
test('each route has one solution, a playable witness and complete hints', () => {
  for (const puzzle of routePacks.flatMap((pack) => pack.puzzles)) {
    const board = decodeNumberlinkDefinition(puzzle.definition);
    if (!board.valid) throw Error(puzzle.title);
    const notation = notationOfDefinition(board.value);
    if (!notation.valid) throw Error(puzzle.title);
    expect(formatNumberlinkNotation(notation.value)).toBe(puzzle.definition);
    expect(
      solveNumberlink(board.value, { checkUniqueness: true })
    ).toMatchObject({ status: 'solved', uniqueness: 'unique' });
    let state = initial;
    for (const action of puzzle.witness) {
      expect(content.hint?.(puzzle.definition, state)).toBe(action);
      const next = content.rules.apply(puzzle.definition, state, action);
      if (!next.accepted) throw Error(puzzle.title);
      state = next.state;
    }
    expect(content.rules.complete(puzzle.definition, state)).toBe(true);
  }
});
test('reject malformed, overlapping or unreachable features', () => {
  for (const tag of [
    'gate=A1:e',
    'gate=B1:n',
    'gate=B1:z',
    'lock=Z@B1',
    'gate=B1:e;lock=A@B1',
    'gate=B1:e;walls=A1-B1',
    'hex=1;gate=B1:s',
  ]) {
    expect(decodeNumberlinkDefinition('NL1:A1A/B1B;' + tag).valid).toBe(false);
  }
});
test('gate direction, waypoint owner and waypoint order apply to saved paths', () => {
  const accepts = (tag: string, pairId: string, steps: number[]) =>
    content.rules.apply(
      'NL1:A3A/B3B;' + tag,
      initial,
      JSON.stringify({
        pairId,
        cells: steps.map((i) => ({ x: i % 5, y: Math.floor(i / 5) })),
      })
    ).accepted;
  expect(accepts('gate=B1:w', 'A', [0, 1])).toBe(false);
  expect(accepts('gate=B1:w', 'A', [4, 3, 2, 1, 0])).toBe(true);
  expect(accepts('lock=B@B1', 'A', [0, 1])).toBe(false);
  expect(accepts('lock=A@C1,A@B1,A@D1', 'A', [0, 1])).toBe(false);
  expect(accepts('lock=A@B1,A@C1,A@D1', 'A', [4, 3, 2, 1, 0])).toBe(true);
});

test('random walks cover every cell on small, rectangular and jumbo boards', () => {
  for (const [width, height] of [
    [2, 2],
    [3, 5],
    [5, 5],
    [15, 14],
    [20, 20],
  ] as const) {
    const { definition, solution } = generateNumberlink(
      { width, height, pairs: [], coverage: 'all', format: 1 },
      () => 0.37
    );
    expect(numberlinkComplete(definition, solution)).toBe(true);
    expect(canGenerate(definition)).toBe(false);
  }
});

test('redraws count toward par and old snapshots keep their original move count', () => {
  const puzzle = signals.puzzles[0];
  if (!puzzle) throw Error('missing puzzle');
  let state = initial;
  for (const action of [puzzle.witness[0], ...puzzle.witness]) {
    const next = content.rules.apply(puzzle.definition, state, action ?? '');
    if (!next.accepted) throw Error('invalid action');
    state = next.state;
  }
  expect(content.moveTarget?.(puzzle.definition, state)).toEqual({
    moves: 4,
    optimalMoves: 3,
  });
  expect(content.statistics?.(puzzle.definition, state)?.['fillPercent']).toBe(
    100
  );
});

test('a draw at the upper bound skips the cut and preserves the original walk', () => {
  const { definition, solution } = generateNumberlink(
    { width: 3, height: 2, pairs: [], coverage: 'all', format: 1 },
    () => 1
  );
  expect(
    solution.paths.map((path) => path.cells.map((cell) => cell.x))
  ).toEqual([
    [0, 1, 2],
    [2, 1, 0],
  ]);
  expect(numberlinkComplete(definition, solution)).toBe(true);
});

test('seeded walk preserves cut order and consumes two draws per shuffle step', () => {
  let seed = 17;
  let draws = 0;
  const { solution } = generateNumberlink(
    { width: 5, height: 4, pairs: [], coverage: 'all', format: 1 },
    () => {
      draws++;
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
  );
  expect(draws).toBe(120);
  expect(
    solution.paths.map((path) => path.cells.map((cell) => cell.y * 5 + cell.x))
  ).toEqual([
    [10, 15, 16, 17],
    [12, 11, 6, 5],
    [0, 1, 2, 7],
    [8, 3, 4, 9],
    [14, 19, 18, 13],
  ]);
});
