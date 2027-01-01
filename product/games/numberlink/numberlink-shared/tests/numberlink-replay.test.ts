import { expect, spyOn, test } from 'bun:test';
import { crossroads } from '@product/numberlink-shared/numberlink-crossroads';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import {
  numberlinkRedraw,
  numberlinkReplay,
  numberlinkReview,
} from '@product/numberlink-shared/numberlink-replay';
import { routePacks } from '@product/numberlink-shared/numberlink-routes';
import { TWO_ROWS, TWO_ROWS_SOLUTION } from './numberlink-fixtures';

const definition = JSON.stringify(TWO_ROWS);
const { rules } = numberlinkPuzzlePacks;

test('a redraw starts at the checked endpoint, protects other paths and counts the real gaps', () => {
  const route = (pairId: string, ...indices: number[]) => ({
    pairId,
    cells: indices.map((i) => ({ x: i % 3, y: Math.floor(i / 3) })),
  });
  const board = 'NL1:A1A/3/3/B1B';
  const shortcut = route('A', 2, 1, 0);
  const fixed = route('B', 11, 10, 9);
  const saved = JSON.stringify({ paths: [shortcut, fixed] });
  const review = numberlinkReview(board, saved);
  if (review?.kind !== 'check') throw new Error('Missing gap check');
  const retry = numberlinkRedraw(review.definition, review.state, 'A1');
  if (!retry) throw new Error('Missing redraw');
  expect(retry.entryCell).toBe(0);
  expect(retry.pair).toEqual({ label: '1', from: 'A1', to: 'C1' });
  expect(retry.start).toEqual({ paths: [fixed] });
  expect(retry.attempt(fixed)).toEqual({ kind: 'other' });
  expect(retry.attempt(route('A', 0, 3, 6, 9))).toEqual({ kind: 'blocked' });
  expect(retry.attempt(shortcut)).toMatchObject({ kind: 'gap', remaining: 6 });
  expect(retry.attempt(route('A', 0, 3, 4, 1, 2))).toMatchObject({
    kind: 'gap',
    remaining: 4,
  });
  const solution = route('A', 0, 3, 6, 7, 8, 5, 4, 1, 2);
  expect(retry.attempt(solution)).toEqual({
    kind: 'complete',
    state: { paths: [fixed, solution] },
  });
  expect(numberlinkRedraw(review.definition, review.state, 'B1')).toBeNull();
  expect(
    numberlinkRedraw(review.definition, { paths: [fixed] }, 'A1')
  ).toBeNull();
  expect(JSON.stringify(review.state)).toBe(saved);
  const result = rules.apply(board, saved, JSON.stringify(solution));
  expect(result.accepted && rules.complete(board, result.state)).toBe(true);
});

test('review reuses the validated drawing and rejects changed input', () => {
  const saved = JSON.stringify(TWO_ROWS_SOLUTION);
  expect(rules.complete(definition, saved)).toBe(true);
  const parse = spyOn(JSON, 'parse');
  try {
    const review = numberlinkReview(definition, saved);
    if (review?.kind !== 'solution') throw Error('Missing solution');
    expect(review.replay.frame(2).state.paths).toEqual([
      ...TWO_ROWS_SOLUTION.paths,
    ]);
    expect(
      parse.mock.calls.filter(([text]) => text === saved || text === definition)
    ).toHaveLength(0);
  } finally {
    parse.mockRestore();
  }
  expect(numberlinkReview(definition, 'invalid')).toBeNull();
  expect(numberlinkReview('invalid', saved)).toBeNull();
});

test('review requires readable, complete progress including coverage', () => {
  const saved = JSON.stringify(TWO_ROWS_SOLUTION);
  expect(numberlinkReplay('bad board', saved)).toBeNull();
  expect(numberlinkReplay(definition, 'bad state')).toBeNull();
  expect(numberlinkReplay(definition, '{"paths":[]}')).toBeNull();
  const unfinished = JSON.stringify({ ...TWO_ROWS, height: 3 });
  expect(rules.validateState(unfinished, saved).valid).toBe(true);
  expect(numberlinkReplay(unfinished, saved)).toBeNull();
});

test('step, isolate and rewind preserve saved order and drawing direction', () => {
  const paths = TWO_ROWS_SOLUTION.paths.toReversed().map((path) => ({
    ...path,
    cells: path.cells.toReversed(),
  }));
  const replay = numberlinkReplay(definition, JSON.stringify({ paths }));
  expect(replay?.practice(1)?.entryCell).toBe(5);
  if (!replay) throw new Error('Missing replay');
  expect(replay.frame(1)).toEqual({
    joined: ['second'],
    state: { paths: paths.slice(0, 1) },
    pair: { label: '2', from: 'C2', to: 'A2' },
  });
  expect(replay.frame(2, true).state.paths).toEqual(paths.slice(1));
  expect(replay.frame(2, true).joined).toEqual(['first']);
  expect(replay.frame(0, true).state.paths).toEqual([]);
  expect(replay.frame(0).pair).toBeUndefined();
  expect(replay.frame(replay.length).state).toEqual({ paths });
});

test('practice removes only the chosen path and protects every other route', () => {
  const replay = numberlinkReplay(
    definition,
    JSON.stringify(TWO_ROWS_SOLUTION)
  );
  if (!replay) throw new Error('Missing replay');
  expect(replay.practice(0)).toBeNull();
  expect(replay.practice(replay.length + 1)).toBeNull();
  const drill = replay.practice(1);
  const [first, second] = TWO_ROWS_SOLUTION.paths;
  if (!drill || !first || !second) throw new Error('Missing practice route');
  expect(drill.entryCell).toBe(0);
  expect(drill.pair).toEqual({ label: '1', from: 'A1', to: 'C1' });
  expect(drill.start).toEqual({ paths: [second] });
  expect(drill.attempt(second)).toEqual({ kind: 'other' });
  const partial = { ...first, cells: first.cells.slice(0, 2) };
  expect(drill.attempt(partial)).toEqual({
    kind: 'partial',
    state: { paths: [second, partial] },
  });
  expect(
    drill.attempt({
      ...partial,
      cells: [...partial.cells, { x: 1, y: 1 }],
    })
  ).toEqual({ kind: 'blocked' });
  expect(drill.attempt({ ...first, cells: [] })).toEqual({
    kind: 'cleared',
    state: drill.start,
  });
  const reversed = { ...first, cells: first.cells.toReversed() };
  expect(drill.attempt(reversed)).toEqual({
    kind: 'complete',
    state: { paths: [second, reversed] },
  });
  expect(drill.start).toEqual({ paths: [second] });
  expect(replay.frame(2).state).toEqual({ paths: [first, second] });
});

test('practice accepts another complete route and counts the gaps in a shortcut', () => {
  const board = { ...TWO_ROWS, height: 3, pairs: TWO_ROWS.pairs.slice(0, 1) };
  const path = (...cells: number[]) => ({
    pairId: 'first',
    cells: cells.map((i) => ({ x: i % 3, y: Math.floor(i / 3) })),
  });
  const paths = [path(0, 3, 6, 7, 8, 5, 4, 1, 2)];
  const replay = numberlinkReplay(
    JSON.stringify(board),
    JSON.stringify({ paths })
  );
  const drill = replay?.practice(1);
  if (!drill) throw new Error('Missing practice route');
  const shortcut = path(0, 1, 2);
  expect(drill.attempt(shortcut)).toEqual({
    kind: 'gap',
    state: { paths: [shortcut] },
    remaining: 6,
  });
  const alternative = path(0, 1, 4, 3, 6, 7, 8, 5, 2);
  expect(drill.attempt(alternative)).toEqual({
    kind: 'complete',
    state: { paths: [alternative] },
  });
  expect(replay?.frame(1).state.paths).toEqual(paths);
});

test('shipped terrain replays reproduce every saved board and preserve crossings', () => {
  for (const puzzle of [crossroads, ...routePacks].flatMap(
    (pack) => pack.puzzles
  )) {
    const states = ['{"paths":[]}'];
    for (const action of puzzle.witness) {
      const result = rules.apply(
        puzzle.definition,
        states.at(-1) ?? '',
        action
      );
      if (!result.accepted) throw new Error(puzzle.title);
      states.push(result.state);
    }
    const replay = numberlinkReplay(puzzle.definition, states.at(-1) ?? '');
    if (!replay) throw new Error(puzzle.title);
    expect(replay.length).toBe(puzzle.witness.length);
    for (const [step, saved] of states.entries()) {
      expect(JSON.stringify(replay.frame(step).state)).toBe(saved);
      const isolated = JSON.stringify(replay.frame(step, true).state);
      expect(rules.validateState(puzzle.definition, isolated).valid).toBe(true);
      const path = replay.frame(step, true).state.paths[0];
      if (path)
        expect(replay.practice(step)?.attempt(path).kind).toBe('complete');
    }
  }
});
