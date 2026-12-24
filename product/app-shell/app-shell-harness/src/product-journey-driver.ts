// @io-wall-ok filesystem
import {
  type DrivenRoute,
  productTrace,
} from '@product/test-world-harness/product-journey';

import { observeCase } from '@platform/gherkin-shared/observed-cases';

type Actions = Readonly<Record<string, () => Promise<void>>>;
type Driver = { events: Actions; observations: Actions };

function required(actions: Actions, label: string) {
  const action = actions[label];
  if (!action) throw new Error('Missing product driver for ' + label);
  return action;
}

export async function playProductRoute(
  world: object,
  name: DrivenRoute,
  driver: Driver
) {
  const root = import.meta.dir + '/../../../specs/';
  const trace = productTrace(
    await Bun.file(root + 'product.machine.json').text(),
    await Bun.file(root + 'journeys.yaml').text(),
    name
  );
  for (const step of trace.steps) {
    await required(driver.events, step.event)();
    for (const target of step.targets)
      await required(driver.observations, target)();
  }
  for (const end of trace.endsIn) await required(driver.observations, end)();
  observeCase(world, trace.caseId);
}
