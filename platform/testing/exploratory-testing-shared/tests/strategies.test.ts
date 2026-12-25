import { describe, expect, test } from 'bun:test';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { ExplorationStrategy } from '@platform/exploratory-testing-shared/strategies';
import {
  allowsFault,
  EXPLORATION_STRATEGIES,
  planExploration,
} from '@platform/exploratory-testing-shared/strategies';
import { createRng } from '@platform/test-runtime-shared/rng';
import { tallyTarget } from './shared-tally-target';

const TARGET = tallyTarget(null);

function planned(
  strategy: ExplorationStrategy,
  seen: ReadonlyMap<string, number> = new Map(),
  target: ScenarioTarget = TARGET,
  seed = 3
) {
  return planExploration(strategy, {
    target,
    rng: createRng(seed),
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

  test('a target with very few actions always keeps one of them', () => {
    const small: ScenarioTarget = {
      ...TARGET,
      actions: TARGET.actions.filter(({ fault }) => fault === null).slice(0, 2),
    };
    for (const strategy of EXPLORATION_STRATEGIES)
      for (let seed = 0; seed < 50; seed++) {
        const { weights } = planned(strategy, new Map(), small, seed);
        expect(Math.max(...Object.values(weights))).toBeGreaterThan(0);
      }
  });

  test('every strategy plans at least one step, and marathons are longest', () => {
    const lengths = EXPLORATION_STRATEGIES.map(
      (strategy) => planned(strategy).maxSteps
    );
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(1);
    expect(planned('marathon').maxSteps).toBe(Math.max(...lengths));
  });
});
