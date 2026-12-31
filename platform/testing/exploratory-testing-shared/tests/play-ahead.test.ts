import { expect, test } from 'bun:test';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import type { PlayAhead } from '@platform/exploratory-testing-shared/exploration-batch';
import { generatedScenarios } from '@platform/exploratory-testing-shared/exploration-batch';
import { counterTarget } from './example-app';
import { tallyTarget } from './shared-tally-target';

const BOUNDS = {
  seed: 'ahead',
  batches: 6,
  scenariosPerBatch: 10,
  schedulesPerBase: 4,
  minimizingReplays: 20,
} as const;

function lastFirst(target: ScenarioTarget): PlayAhead {
  return async (batch) => {
    const outcomes = [];
    for (const scenario of (
      await generatedScenarios(target, batch)
    ).toReversed())
      outcomes.push(await scenario.execute());
    return outcomes.toReversed();
  };
}

test.each([
  ['a correct target', counterTarget()],
  ['a target with a defect', tallyTarget('wrong-sum')],
] as const)(
  'scenarios of %s that were played ahead in another order change nothing',
  async (_name, target) => {
    const inTurn = await exploreWithinBounds(target, BOUNDS);
    const ahead = await exploreWithinBounds(target, {
      ...BOUNDS,
      playAhead: lastFirst(target),
    });
    expect(ahead).toEqual(inTurn);
    expect(inTurn.tally.batches).toBeGreaterThanOrEqual(BOUNDS.batches);
  }
);

test('a batch refuses outcomes that do not cover every run', async () => {
  const target = counterTarget();
  const missing: PlayAhead = async (batch) =>
    (await lastFirst(target)(batch)).slice(1);
  await expect(
    exploreWithinBounds(target, { ...BOUNDS, playAhead: missing })
  ).rejects.toThrow('every run of a batch is played ahead');
});
