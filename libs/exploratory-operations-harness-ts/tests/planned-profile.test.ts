import { expect, test } from 'bun:test';
import { plannedProfile } from '../src/planned-profile';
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
