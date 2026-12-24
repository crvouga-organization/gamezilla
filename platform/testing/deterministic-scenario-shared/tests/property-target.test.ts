import { expect, test } from 'bun:test';
import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import {
  IncompatibleReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import fc from 'fast-check';

const COMMON = {
  domain: 'gameplay',
  guarantee: 'safety',
  scope: 'one list',
  timing: 'step',
  severity: 'low',
  evidence: 'the list',
  basis: 'the fixture itself',
  needs: [],
  trust: 'proven',
} as const;

function isNumbers(value: JsonValue): value is number[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'number')
  );
}

const target = propertyTarget({
  id: 'test/sorting',
  title: 'Sorting',
  domain: 'gameplay',
  sources: ['platform/testing/deterministic-scenario-shared/tests'],
  mechanisms: ['property-based'],
  input: fc.array(fc.nat()),
  isInput: isNumbers,
  features: (numbers) => [`length:${String(Math.min(numbers.length, 3))}`],
  invariants: [
    {
      ...COMMON,
      id: 'sorting.keeps-length',
      contract: 'Sorting keeps every entry.',
      check: (numbers) => {
        if (numbers.toSorted().length !== numbers.length)
          throw new Error('an entry is gone');
      },
    },
    {
      ...COMMON,
      id: 'sorting.is-numeric',
      contract: 'Sorting orders by value.',
      check: (numbers) => {
        const sorted = numbers.toSorted();
        for (const [at, value] of sorted.entries())
          if (value < (sorted[at - 1] ?? 0)) throw new Error('out of order');
      },
    },
  ],
});

function sorting(input: JsonValue) {
  return replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 0,
      input,
      network: null,
      steps: [],
      decisions: null,
    },
    null
  );
}

test('every invariant is evaluated on a good input', async () => {
  const { failure, checks, features } = await sorting([1, 2, 3]);
  expect(failure).toBeNull();
  expect(checks).toEqual({
    'sorting.keeps-length': 1,
    'sorting.is-numeric': 1,
  });
  expect(features).toEqual([
    'length:3',
    'inv:sorting.keeps-length',
    'inv:sorting.is-numeric',
  ]);
});

test('a broken invariant is named, without a simulator in between', async () => {
  const { failure } = await sorting([10, 9]);
  expect(failure).toMatchObject({
    kind: 'invariant',
    invariant: 'sorting.is-numeric',
    message: 'out of order',
  });
  expect(target.simulated).toBe(false);
});

test('an input of an older shape is incompatible, not fixed', async () => {
  await expect(sorting({ numbers: [] })).rejects.toThrow(IncompatibleReplay);
});
