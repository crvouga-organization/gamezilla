import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { scenariosOf } from '@platform/exploratory-testing-shared/exploratory-suite';
import { appsTarget } from '../src/app-target';
import { changesOnScreen, type LOOKERS } from './changes-on-screen';

const target = appsTarget();
const LEAST_CHANGED = 12;

const hasChangedSomething = (observed: unknown): boolean =>
  typeof observed === 'object' &&
  observed !== null &&
  'aimedChanges' in observed &&
  observed.aimedChanges === 1;

export function sweepChanges(looker: (typeof LOOKERS)[number]): void {
  test(`what somebody changes reaches every screen that ${looker} has had open for a while`, async () => {
    const broken: string[] = [];
    let changed = 0;
    for (const scenario of scenariosOf(target, changesOnScreen(looker))) {
      const { failure, observed } = await replayScenario(
        target,
        scenario,
        null
      );
      if (failure !== null)
        broken.push(`${failure.message}\nreplay: ${JSON.stringify(scenario)}`);
      if (hasChangedSomething(observed)) changed += 1;
    }
    expect(broken).toEqual([]);
    expect(changed).toBeGreaterThanOrEqual(LEAST_CHANGED);
  });
}
