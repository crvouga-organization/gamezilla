import { describe, expect, test } from 'bun:test';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { exploreWithinBounds } from '@pkgs/exploratory-testing-shared-ts/bounded-exploration';
import { BOUNDS, findDefect } from './find-defect';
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
const SMALLEST_CASE = 4;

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
    const { finding } = await findDefect(target, invariant);
    const { minimized, original, failure, classification } = finding;
    expect(classification.reproduction).toBe('confirmed');
    expect(original.failure?.fingerprint).toBe(failure.fingerprint);
    expect(minimized.scenario.steps.length).toBeLessThanOrEqual(SMALLEST_CASE);
    expect(minimized.scenario.steps.every(target.accepts)).toBe(true);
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
