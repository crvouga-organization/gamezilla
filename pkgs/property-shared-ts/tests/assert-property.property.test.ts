import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import { arbJsonValue } from '@pkgs/property-shared-ts/json';
import fc from 'fast-check';

function failingProperty() {
  return fc.property(fc.integer({ min: 5, max: 1000 }), (n) => n < 5);
}

type PbtVariable = 'PBT_NUM_RUNS' | 'PBT_RANDOM' | 'FC_SEED';

function withPbtEnv(
  settings: readonly (readonly [PbtVariable, string | undefined])[],
  run: () => void
): void {
  const saved = new Map<PbtVariable, string | undefined>();
  for (const [key, value] of settings) {
    saved.set(key, process.env[key]);
    setPbtEnv(key, value);
  }
  try {
    run();
  } finally {
    for (const [key, value] of saved) setPbtEnv(key, value);
  }
}

function setPbtEnv(key: PbtVariable, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, key);
  else process.env[key] = value;
}

function samples(numRuns: number, seed?: number): number[] {
  const seen: number[] = [];
  assertProperty(
    'record',
    fc.property(fc.nat(), (n) => {
      seen.push(n);
    }),
    { numRuns, ...(seed === undefined ? {} : { seed }) }
  );
  return seen;
}

describe('assertProperty', () => {
  test('uses the pinned seed by default and respects an explicit seed in random mode', () => {
    withPbtEnv(
      [
        ['FC_SEED', undefined],
        ['PBT_RANDOM', '0'],
      ],
      () => {
        expect(samples(10)).toEqual(samples(10));
      }
    );
    withPbtEnv(
      [
        ['FC_SEED', undefined],
        ['PBT_RANDOM', '1'],
      ],
      () => {
        expect(samples(10, 72)).toEqual(samples(10, 72));
      }
    );
  });

  test('the environment budget raises local budgets and preserves larger ones', () => {
    withPbtEnv([['PBT_NUM_RUNS', '200']], () => {
      expect(samples(10)).toHaveLength(200);
      expect(samples(250)).toHaveLength(250);
    });
    withPbtEnv([['PBT_NUM_RUNS', undefined]], () => {
      expect(samples(10)).toHaveLength(10);
    });
  });
});

describe('assertProperty seed replay and failures', () => {
  test('replays the explicit seed in random mode even with a local seed', () => {
    let expected: number[] = [];
    withPbtEnv(
      [
        ['FC_SEED', undefined],
        ['PBT_RANDOM', '0'],
        ['PBT_NUM_RUNS', undefined],
      ],
      () => {
        expected = samples(10, -42);
      }
    );
    withPbtEnv(
      [
        ['FC_SEED', '-42'],
        ['PBT_RANDOM', '1'],
        ['PBT_NUM_RUNS', undefined],
      ],
      () => {
        expect(samples(10, 13)).toEqual(expected);
        expect(samples(10, 27)).toEqual(expected);
      }
    );
  });

  test('a failing property throws with its counterexample', () => {
    expect(() => assertProperty('fails', failingProperty())).toThrow(
      /Counterexample/
    );
  });

  test('property: JSON arbitraries survive a JSON round-trip', () => {
    assertProperty(
      'json round-trip',
      fc.property(arbJsonValue(), (value) => {
        expect(JSON.parse(JSON.stringify(value))).toEqual(value);
      })
    );
  });
});

test('invalid budgets and replay seeds fail before sampling', () => {
  for (const value of ['-1', '0', '0.5', 'x', 'Infinity']) {
    withPbtEnv([['PBT_NUM_RUNS', value]], () =>
      expect(() => samples(2)).toThrow('PBT_NUM_RUNS')
    );
  }
  for (const value of ['1.5', 'x', ' ', '2147483648']) {
    withPbtEnv([['FC_SEED', value]], () =>
      expect(() => samples(2)).toThrow('FC_SEED')
    );
  }
  expect(() => samples(0)).toThrow('numRuns');
});

test('async failures retain the minimized input and replay settings', async () => {
  await expect(
    assertProperty(
      'async defect',
      fc.asyncProperty(fc.integer({ min: 5, max: 1000 }), (n) =>
        Promise.resolve(n < 5)
      )
    )
  ).rejects.toThrow(
    /async defect[\s\S]*FC_SEED=-?\d+ PBT_NUM_RUNS=\d+[\s\S]*Counterexample: \[5\]/
  );
});
