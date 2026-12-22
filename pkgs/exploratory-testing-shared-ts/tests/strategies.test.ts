import { describe, expect, test } from 'bun:test';
import type { ExplorationStrategy } from '@pkgs/exploratory-testing-shared-ts/strategies';
import {
  allowsFault,
  EXPLORATION_STRATEGIES,
  planExploration,
} from '@pkgs/exploratory-testing-shared-ts/strategies';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import { tallyTarget } from './shared-tally-target';

const TARGET = tallyTarget(null);

function planned(
  strategy: ExplorationStrategy,
  seen: ReadonlyMap<string, number> = new Map()
) {
  return planExploration(strategy, {
    target: TARGET,
    rng: createRng(3),
    seen,
    corpus: [],
  });
}

describe('exploration strategies', () => {
  test.each(['baseline', 'boundary', 'systematic'] as const)(
    '%s explores without any fault',
    (strategy) => {
      const { weights, faults } = planned(strategy);
      expect(faults).toBe('none');
      expect(weights['restartServer']).toBe(0);
    }
  );

  test('fault levels only ever add to the level below', () => {
    expect(allowsFault('ordinary', 'none')).toBe(true);
    expect(allowsFault('ordinary', 'ordinary')).toBe(true);
    expect(allowsFault('ordinary', 'harsh')).toBe(false);
    expect(allowsFault('extreme', 'harsh')).toBe(true);
  });

  test('rare favours what was done least', () => {
    const { weights } = planned(
      'rare',
      new Map([
        ['act:add', 5_000],
        ['act:leave', 0],
      ])
    );
    expect(weights['leave'] ?? 0).toBeGreaterThan(weights['add'] ?? 0);
  });

  test('every strategy plans at least one step, and marathons are longest', () => {
    const lengths = EXPLORATION_STRATEGIES.map(
      (strategy) => planned(strategy).maxSteps
    );
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(1);
    expect(planned('marathon').maxSteps).toBe(Math.max(...lengths));
  });
});
