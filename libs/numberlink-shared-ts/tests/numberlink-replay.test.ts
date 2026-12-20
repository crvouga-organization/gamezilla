import { expect, spyOn, test } from 'bun:test';
import { crossroads } from '@libs/numberlink-shared-ts/numberlink-crossroads';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import {
  numberlinkReplay,
  numberlinkReview,
} from '@libs/numberlink-shared-ts/numberlink-replay';
import { routePacks } from '@libs/numberlink-shared-ts/numberlink-routes';
import { TWO_ROWS, TWO_ROWS_SOLUTION } from './numberlink-fixtures';

const definition = JSON.stringify(TWO_ROWS);
const { rules } = numberlinkPuzzleContent;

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
    }
  }
});
