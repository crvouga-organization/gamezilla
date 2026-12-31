import { expect, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import {
  IncompatibleReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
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

function played(on: ScenarioTarget, input: JsonValue) {
  return replayScenario(
    on,
    {
      target: on.id,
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

const sorting = (input: JsonValue) => played(target, input);

test('every invariant is evaluated on a good input', async () => {
  const { failure, checks, features } = await sorting([1, 2, 3]);
  expect(failure).toBeNull();
  expect(checks).toEqual({
    'code.nothing-fails-unseen': 1,
    'sorting.keeps-length': 1,
    'sorting.is-numeric': 1,
  });
  expect(features).toEqual([
    'length:3',
    'inv:sorting.keeps-length',
    'inv:sorting.is-numeric',
    'inv:code.nothing-fails-unseen',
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

test('an assertion that a check never sees is a failure of its own', async () => {
  const [first] = target.invariants.filter(
    ({ id }) => id === 'sorting.keeps-length'
  );
  if (first === undefined) throw new Error('the fixture has invariants');
  const hiding = propertyTarget({
    id: 'test/hiding',
    title: 'Hiding',
    domain: 'gameplay',
    sources: ['platform/testing/deterministic-scenario-shared/tests'],
    mechanisms: ['property-based'],
    input: fc.array(fc.nat()),
    isInput: isNumbers,
    invariants: [
      {
        ...first,
        check: (numbers) => {
          try {
            assert.nonEmptyArray(numbers, 'there is something to sort');
          } catch {
            return;
          }
        },
      },
    ],
  });
  expect((await played(hiding, [1])).failure).toBeNull();
  expect((await played(hiding, [])).failure).toMatchObject({
    kind: 'crash',
    invariant: 'code.nothing-fails-unseen',
    message: 'there is something to sort',
  });
});

test('an input of an older shape is incompatible, not fixed', async () => {
  await expect(sorting({ numbers: [] })).rejects.toThrow(IncompatibleReplay);
});
