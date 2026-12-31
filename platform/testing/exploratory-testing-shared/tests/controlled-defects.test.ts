import { describe, expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import type { ExploratoryFinding } from '@platform/exploratory-testing-shared/exploratory-finding';
import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  DEFECT_SEARCH,
  findDefect,
} from '@platform/exploratory-testing-shared/find-defect';
import type { Defect } from './shared-tally';
import { tallyTarget } from './shared-tally-target';

const EXPECTED: readonly (readonly [Defect, string])[] = [
  ['counts-duplicates', 'tally.counts-once'],
  ['wrong-sum', 'tally.adds-up'],
  ['forgets-acknowledged', 'tally.keeps-acknowledged'],
  ['lets-guests-add', 'tally.members-only'],
  ['leaks-timer', 'tally.leaves-nothing-behind'],
  ['never-retries', 'tally.agrees-in-the-end'],
  ['forgets-receipts-on-restart', 'tally.counts-once'],
  ['shows-older-total', 'tally.never-goes-back'],
  ['loses-concurrent-add', 'tally.adds-up'],
  ['crashes-at-ten', 'crash'],
];
const SMALLEST_CASE = 5;
const BOUNDS = { batches: 14, scenariosPerBatch: 40 } as const;
const THOROUGHLY = {
  ...DEFECT_SEARCH,
  batches: 70,
  scenariosPerBatch: BOUNDS.scenariosPerBatch,
  minimizingReplays: 400,
} as const;

async function needlessSteps(
  target: ScenarioTarget,
  { minimized: { scenario }, failure }: ExploratoryFinding
): Promise<readonly string[]> {
  const outcomes = await Promise.all(
    scenario.steps.map((_, at) =>
      replayScenario(
        target,
        { ...scenario, steps: scenario.steps.toSpliced(at, 1) },
        null
      )
    )
  );
  return scenario.steps
    .filter(
      (_, at) => outcomes[at]?.failure?.fingerprint === failure.fingerprint
    )
    .map(({ action }) => action);
}

everyRuleCanFail(
  [tallyTarget(null)],
  EXPECTED.map(([, breaks]) => ({ breaks }))
);

describe('exploratory testing of a system with one known defect', () => {
  test('finds nothing when there is no defect', async () => {
    const { problems, tally } = await exploreWithinBounds(tallyTarget(null), {
      ...BOUNDS,
      seed: 'sound',
    });
    expect(problems).toEqual([]);
    expect(tally.scenarios).toBe(BOUNDS.batches * BOUNDS.scenariosPerBatch);
  });

  test.each(EXPECTED)('finds %s as %s', async (defect, invariant) => {
    const target = tallyTarget(defect);
    const { finding } = await findDefect(target, invariant, THOROUGHLY);
    const { minimized, original, failure, classification } = finding;
    expect(classification.reproduction).toBe('confirmed');
    expect(original.failure?.fingerprint).toBe(failure.fingerprint);
    expect(minimized.scenario.steps.length).toBeLessThanOrEqual(SMALLEST_CASE);
    expect(minimized.scenario.steps.every(target.accepts)).toBe(true);
    expect(await needlessSteps(target, finding)).toEqual([]);
    const again = await replayScenario(
      target,
      JSON.parse(JSON.stringify(minimized.scenario)),
      null
    );
    expect(again.failure?.fingerprint).toBe(failure.fingerprint);
    const repaired = await replayScenario(
      tallyTarget(null),
      minimized.scenario,
      null
    );
    expect(repaired.failure).toBeNull();
  });
});
