import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { crossroads } from '@product/numberlink-shared/numberlink-crossroads';
import { encodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { numberlinkGameShared } from '@product/numberlink-shared/numberlink-game';
import { numberlinkPuzzleContent } from '@product/numberlink-shared/numberlink-puzzle-content';
import { routePacks } from '@product/numberlink-shared/numberlink-routes';
import { encodeNumberlinkState } from '@product/numberlink-shared/numberlink-state';
import fc from 'fast-check';
import { rowBoard, TWO_ROWS, TWO_ROWS_SOLUTION } from './numberlink-fixtures';

test('the opaque capability produces the same validated states and completion as Numberlink rules', () => {
  assertProperty(
    'opaque Numberlink states',
    fc.property(
      fc.integer({ min: 2, max: 8 }),
      fc.integer({ min: 2, max: 8 }),
      (width, height) => {
        const { definition, solution } = rowBoard(width, height);
        const encoded = encodeNumberlinkDefinition(definition);
        const initial = numberlinkPuzzleContent.rules.initial(encoded);
        expect(initial.accepted).toBe(true);
        if (!initial.accepted) throw new Error('valid definition refused');
        let state = initial.state;
        for (const path of solution.paths) {
          const changed = numberlinkPuzzleContent.rules.apply(
            encoded,
            state,
            JSON.stringify(path)
          );
          expect(changed.accepted).toBe(true);
          if (!changed.accepted) throw new Error('valid row path refused');
          state = changed.state;
          expect(
            numberlinkPuzzleContent.rules.validateState(encoded, state)
          ).toEqual({ valid: true });
        }
        expect(numberlinkPuzzleContent.rules.complete(encoded, state)).toBe(
          true
        );
        expect(
          numberlinkPuzzleContent.validatePublication?.(encoded, {
            actions: [],
            state,
          })
        ).toEqual({ valid: true });
        expect(numberlinkPuzzleContent.statistics?.(encoded, state)).toEqual({
          connectedPairs: height,
          totalPairs: height,
          coveredCells: width * height,
          totalCells: width * height,
          fillPercent: 100,
        });
      }
    )
  );
});

test('publication requires a valid solved witness or a successful search using the same coverage rule', () => {
  const definition = encodeNumberlinkDefinition(TWO_ROWS);
  const solution = encodeNumberlinkState(TWO_ROWS, TWO_ROWS_SOLUTION);
  expect(
    numberlinkPuzzleContent.validatePublication?.(definition, {
      actions: [],
      state: solution,
    })
  ).toEqual({ valid: true });
  expect(
    numberlinkPuzzleContent.validatePublication?.(definition, {
      actions: [],
      state: '{"paths":[]}',
    })
  ).toMatchObject({ valid: false });
  expect(numberlinkPuzzleContent.validatePublication?.(definition)).toEqual({
    valid: true,
  });
  const impossible = encodeNumberlinkDefinition({
    format: 1,
    width: 2,
    height: 2,
    coverage: 'all',
    pairs: [
      {
        id: 'first',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    ],
  });
  expect(
    numberlinkPuzzleContent.validatePublication?.(impossible)
  ).toMatchObject({ valid: false, issues: [{ code: 'unsolvable' }] });
  const result = numberlinkPuzzleContent.solver?.solve(definition);
  expect(result?.status).toBe('solved');
  if (result?.status === 'solved')
    expect(
      numberlinkPuzzleContent.rules.complete(definition, result.state)
    ).toBe(true);
});

test('untrusted definitions, states and action encodings are refused through the public capability', () => {
  const definition = encodeNumberlinkDefinition(TWO_ROWS);
  const state = '{"paths":[]}';
  assertProperty(
    'opaque boundary validation',
    fc.property(fc.jsonValue(), (input) => {
      const text = JSON.stringify(input);
      expect(() =>
        numberlinkPuzzleContent.rules.validateDefinition(text)
      ).not.toThrow();
      expect(() => numberlinkPuzzleContent.rules.initial(text)).not.toThrow();
      expect(() =>
        numberlinkPuzzleContent.rules.validateState(definition, text)
      ).not.toThrow();
      expect(() =>
        numberlinkPuzzleContent.rules.apply(definition, state, text)
      ).not.toThrow();
      expect(() =>
        numberlinkPuzzleContent.rules.complete(definition, text)
      ).not.toThrow();
    })
  );
  expect(
    numberlinkPuzzleContent.rules.apply(definition, state, 'broken')
  ).toMatchObject({ accepted: false });
  expect(numberlinkPuzzleContent.rules.complete('broken', state)).toBe(false);
  expect(numberlinkGameShared.puzzleContent).toBe(numberlinkPuzzleContent);
  expect(numberlinkPuzzleContent.starterPacks).toEqual([
    crossroads,
    ...routePacks,
  ]);
  expect('turnGame' in numberlinkGameShared).toBe(false);
  expect('automation' in numberlinkGameShared).toBe(false);
});

const grid = Array.from({ length: 9 }, (_, index) => index);
const cell = (index: number) => ({ x: index % 3, y: Math.floor(index / 3) });

function pathsBetween(start: number, end: number): number[][] {
  let frontier = [[start]];
  const paths: number[][] = [];
  for (let length = 1; length <= 9; length++) {
    const next: number[][] = [];
    for (const path of frontier) {
      const last = path.at(-1);
      if (last === undefined) throw new Error('Empty route');
      if (last === end) {
        paths.push(path);
        continue;
      }
      const { x, y } = cell(last);
      const adjacent = grid.filter(
        (n) => Math.abs(cell(n).x - x) + Math.abs(cell(n).y - y) === 1
      );
      for (const n of adjacent.filter((n) => !path.includes(n)))
        next.push([...path, n]);
    }
    frontier = next;
  }
  return paths;
}

function checkRoutes(definition: string, paths: number[][]) {
  const { rules, solver, statistics, validatePublication } =
    numberlinkPuzzleContent;
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error(definition);
  const solutions = new Set<string>();
  for (const path of paths) {
    const route = { pairId: 'A', cells: path.map(cell) };
    const action = JSON.stringify(route);
    const applied = rules.apply(definition, initial.state, action);
    if (!applied.accepted) throw new Error(definition + action);
    expect(JSON.parse(applied.state)).toEqual({ paths: [route] });
    const solved = path.length === 9;
    expect(rules.complete(definition, applied.state)).toBe(solved);
    expect(statistics?.(definition, applied.state)).toEqual({
      totalCells: 9,
      coveredCells: path.length,
      fillPercent: Math.floor((100 * path.length) / 9),
      totalPairs: 1,
      connectedPairs: 1,
    });
    expect(
      validatePublication?.(definition, {
        actions: [action],
        state: applied.state,
      }).valid
    ).toBe(solved);
    if (solved) solutions.add(applied.state);
  }
  const solution = solver?.solve(definition);
  expect(solution?.status).toBe(solutions.size === 0 ? 'unsolvable' : 'solved');
  if (solution?.status === 'solved') {
    expect(solutions.has(solution.state)).toBe(true);
    expect(solution.uniqueness).toBe(
      solutions.size === 1 ? 'unique' : 'multiple'
    );
  }
}

test('all 3x3 endpoint pairs agree with exhaustive grid routes for current and legacy layouts', () => {
  for (const start of grid) {
    for (const end of grid.slice(start + 1)) {
      const paths = pathsBetween(start, end);
      const rows = [0, 3, 6].map((index) =>
        grid
          .slice(index, index + 3)
          .map((n) => (n === start || n === end ? 'A' : '.'))
          .join('')
          .replace(/\.+/g, (run) => String(run.length))
      );
      const definition = 'NL1:' + rows.join('/');
      checkRoutes(definition, paths);
      checkRoutes(definition + ';cover=pairs', paths);
    }
  }
});

test('full-length routes cannot claim completion with illegal steps or duplicate cells', () => {
  const definition = 'NL1:A2/3/2A';
  const { rules, validatePublication, statistics } = numberlinkPuzzleContent;
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error(definition);
  for (const indices of [
    [0, 1, 2, 5, 4, 3, 4, 7, 8],
    [0, 1, 2, 4, 5, 3, 6, 7, 8],
    [0, 1, 2, 5, 4, 3, 6, 9, 8],
  ]) {
    const route = { pairId: 'A', cells: indices.map(cell) };
    const action = JSON.stringify(route);
    const state = JSON.stringify({ paths: [route] });
    expect(rules.apply(definition, initial.state, action).accepted).toBe(false);
    expect(rules.validateState(definition, state).valid).toBe(false);
    expect(rules.complete(definition, state)).toBe(false);
    expect(statistics?.(definition, state)).toEqual({});
    expect(
      validatePublication?.(definition, { state, actions: [action] }).valid
    ).toBe(false);
  }
});
