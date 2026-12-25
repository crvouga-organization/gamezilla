import { expect, test } from 'bun:test';
import { comparesFidelities, plannedProfile } from '../src/planned-profile';
import { generation, hoursAgo, state } from './health-facts';
import { NOW } from './surroundings';

const explored = (deepHoursAgo: number | null, since: number) => {
  const before = state([
    ...(deepHoursAgo === null
      ? []
      : [
          generation(1, {
            profile: 'deep',
            startedAt: hoursAgo(deepHoursAgo),
          }),
        ]),
    generation(2, { startedAt: hoursAgo(1) }),
  ]);
  return { ...before, history: { ...before.history, since: hoursAgo(since) } };
};

test.each([
  ['the first exploration is a standard one', null, 'standard'],
  ['no deep one in the first day', explored(null, 23), 'standard'],
  ['a deep one after a day without one', explored(null, 25), 'deep'],
  ['a standard one after a recent deep one', explored(23, 900), 'standard'],
  ['a deep one a day after the last', explored(25, 900), 'deep'],
] as const)('%s', (_name, saved, profile) => {
  expect(plannedProfile('auto', saved, NOW)).toBe(profile);
});

test('a requested profile is used as it is, and only a known one', () => {
  expect(plannedProfile('quick', explored(null, 900), NOW)).toBe('quick');
  expect(() => plannedProfile('thorough', null, NOW)).toThrow(
    'a profile is one of quick, standard, deep'
  );
});

const ADAPTER = 'platform/room/room-client/src/live-connection.ts';
const RULES = 'product/play/chess-shared/src/chess.ts';
const comparedAgo = (hours: number) =>
  state([
    generation(1, {
      startedAt: hoursAgo(hours),
      comparisons: { agrees: 4 },
    }),
    generation(2, { startedAt: hoursAgo(1), comparisons: {} }),
  ]);

test.each([
  ['every deep generation compares', 'deep', [], true],
  ['an unchanged adapter waits for the deep one', 'standard', [], false],
  ['a changed adapter is compared soon', 'standard', [ADAPTER], true],
  ['rules behave alike at every fidelity', 'standard', [RULES], false],
  ['a quick generation never compares', 'quick', [ADAPTER], false],
] as const)('%s', (_name, profile, changed, expected) => {
  const facts = { changed, now: NOW };
  expect(comparesFidelities(profile, comparedAgo(9), facts)).toBe(expected);
});

test('a history without any comparison starts with one', () => {
  const facts = { changed: [], now: NOW };
  expect(comparesFidelities('standard', explored(null, 1), facts)).toBe(true);
  expect(comparesFidelities('quick', explored(null, 1), facts)).toBe(false);
});

test('a changed adapter is not compared again within hours', () => {
  expect(
    comparesFidelities('standard', comparedAgo(2), {
      changed: [ADAPTER],
      now: NOW,
    })
  ).toBe(false);
});
