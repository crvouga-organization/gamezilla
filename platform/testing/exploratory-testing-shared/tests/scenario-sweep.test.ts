import { expect, test } from 'bun:test';
import {
  inMixedOrder,
  scenariosOf,
  sweep,
  sweepSuite,
  sweptDefectSuite,
} from '@platform/exploratory-testing-shared/exploratory-suite';
import { tallyTarget } from './shared-tally-target';

const correct = tallyTarget(null);
const faulty = tallyTarget('wrong-sum');

const adds = (...amounts: number[]) => ({
  input: null,
  steps: amounts.map((by) => ({ action: 'add', args: ['ann', by] })),
});

const LISTED = [adds(1), adds(3), adds(2), adds(2, 3), adds(1, 2)];

test('a sweep names every listed scenario that breaks a rule', async () => {
  const scenarios = scenariosOf(faulty, LISTED);
  const all = await sweep(faulty, scenarios, () => false);
  expect(
    all.map(({ rule, scenario }) => [rule, scenarios.indexOf(scenario)])
  ).toEqual([
    ['tally.adds-up', 1],
    ['tally.adds-up', 3],
  ]);
  const first = await sweep(faulty, scenarios, ({ length }) => length === 1);
  expect(first).toEqual(all.slice(0, 1));
});

const leaves = (...people: string[]) => ({
  input: null,
  steps: people.map((person) => ({ action: 'leave', args: [person] })),
});

test.each([
  ['that no longer exists', adds(9)],
  ['nobody could carry out', leaves('ann', 'bob', 'guest')],
])('a listed command %s proves nothing', async (_why, listed) => {
  const scenarios = scenariosOf(correct, [adds(1), listed]);
  await expect(sweep(correct, scenarios, () => false)).rejects.toThrow(
    'refused a listed command'
  );
});

test('a listed scenario is the same one in every order', () => {
  const scenarios = scenariosOf(correct, LISTED);
  const mixed = inMixedOrder(scenarios, 'a');
  expect(mixed).not.toEqual(scenarios);
  expect(mixed.toSorted((a, b) => a.seed - b.seed)).toEqual([...scenarios]);
  expect(inMixedOrder(scenarios, 'a')).toEqual(mixed);
});

sweepSuite(correct, LISTED);
sweptDefectSuite(
  [{ name: 'wrong-sum', breaks: 'tally.adds-up', faulty, correct }],
  () => LISTED
);
