import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { worldOf } from '../src/journey-world';
import type { Look } from '../src/outages';
import { lookAround } from '../src/survey';
import { appTarget } from '../src/targets';
import type { AppDefect } from './app-defects';

export const lookWhenEveryStepWasPossible: Look = (s) => {
  const { impossible } = worldOf(s).hands;
  expect(impossible, 'steps that nobody could take').toEqual([]);
  return lookAround(s);
};

export async function brokenIn(
  target: ScenarioTarget,
  scenario: Scenario
): Promise<string> {
  const { failure } = await replayScenario(target, scenario, null);
  if (failure === null) return 'nothing';
  return failure.invariant ?? `${failure.kind}: ${failure.message}`;
}

export function defectsAreCaught(defects: readonly AppDefect[]): void {
  test.each(defects.map((defect) => [defect.name, defect] as const))(
    'an app that %s is caught',
    async (_name, { breaks, scenario, alter }) => {
      const broken = appTarget({ id: `${scenario.target}@defect`, alter });
      expect(await brokenIn(broken, scenario)).toBe(breaks);
    }
  );
}
