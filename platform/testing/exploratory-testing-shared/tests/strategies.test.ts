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

  test.each(['baseline', 'stateful', 'mutation', 'systematic'] as const)(
    '%s favours what was never done, and nothing once all was done',
    (strategy) => {
      const once = ['act:add', 1] as const;
      const { weights } = planned(strategy, new Map([once]));
      expect(weights['leave'] ?? 0).toBeGreaterThan(weights['add'] ?? 0);
      const later = planned(strategy, new Map([once, ['act:leave', 7]]));
      expect(later.weights['leave']).toBe(later.weights['add']);
    }
  );
});

describe('when a fault counts as tried', () => {
  test('a fault is done only once ordinary work followed it', () => {
    const done = [
      ['act:add', 5],
      ['act:leave', 5],
      ['act:restartServer', 5],
    ] as const;
    const alone = planned('stateful', new Map(done)).weights;
    expect(alone['restartServer'] ?? 0).toBeGreaterThan(alone['add'] ?? 0);
    const followed = planned(
      'stateful',
      new Map([...done, ['pair:restartServer>add', 1]])
    ).weights;
    expect(followed['restartServer']).toBe(followed['add']);
  });

  test('a fault that is armed first is done only once it struck', () => {
    const armed = [
      ['act:add', 5],
      ['act:leave', 5],
      ['act:restartServer', 5],
      ['pair:restartServer>add', 5],
      ['watch:restartServer', 5],
    ] as const;
    const waiting = planned('stateful', new Map(armed)).weights;
    expect(waiting['restartServer'] ?? 0).toBeGreaterThan(waiting['add'] ?? 0);
    const struck = planned(
      'stateful',
      new Map([...armed, ['fired:restartServer', 1]])
    ).weights;
    expect(struck['restartServer']).toBe(struck['add']);
  });
});

describe('the shape of a plan', () => {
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
