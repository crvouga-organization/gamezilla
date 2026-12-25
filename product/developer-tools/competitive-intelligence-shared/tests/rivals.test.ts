import { expect, test } from 'bun:test';
import { compareRival, scoreboard } from '../src/comparison';
import type { Observation } from '../src/knowledge-model';
import { competitor, knowledge, observation } from './fixtures';

const REASON = 'A reason long enough to be valid.';
const base = knowledge();

function partly(rating: number, rivals: readonly Partial<Observation>[]) {
  return knowledge({
    ours: {
      ...base.ours,
      capabilities: base.ours.capabilities.map((entry) => ({
        ...entry,
        status: 'partial' as const,
        quality: { rating, reason: REASON },
      })),
    },
    competitors: rivals.map((over, index) =>
      competitor({
        id: `rival-${String(index)}`,
        observations: [observation(over)],
      })
    ),
  });
}

function verdicts(state: ReturnType<typeof partly>): (string | undefined)[] {
  return state.competitors.map(
    (rival) => compareRival(state, rival)[0]?.verdict
  );
}

const quality = (rating: number) => ({ rating, reason: REASON });

test('part of a feature only trails a rival that offers more', () => {
  const state = partly(3, [
    { quality: quality(2) },
    { quality: quality(3) },
    { quality: null },
    { availability: 'partial', quality: quality(3) },
    { availability: 'partial', quality: null },
  ]);
  expect(verdicts(state)).toEqual([
    'ahead',
    'incomplete',
    'incomplete',
    'level',
    'unrated',
  ]);
});

test('a rival nobody studied is not a win, one checked without it is', () => {
  const state = partly(3, [{ availability: 'not-observed', quality: null }]);
  expect(verdicts(state)).toEqual(['unmatched']);
  const unstudied = {
    ...state,
    competitors: [competitor({ observations: [] })],
  };
  expect(verdicts(unstudied)).toEqual(['unknown']);
});

test('the scoreboard counts one verdict per feature and rival', () => {
  const state = partly(3, [{ quality: quality(2) }, { quality: quality(5) }]);
  expect(scoreboard(state).map((row) => row.score)).toEqual([
    { behind: 0, level: 0, ahead: 1, onlyOurs: 0, unproven: 0 },
    { behind: 1, level: 0, ahead: 0, onlyOurs: 0, unproven: 0 },
  ]);
  expect(scoreboard(state, 'elsewhere')).toEqual([]);
});
