// @io-wall-ok filesystem
import { join, resolve } from 'node:path';
import {
  type DrivenRoute,
  productTrace,
} from '@product/test-world-harness/product-journey';

import { productSpecFile } from '@platform/conformance-server/spec-locations';
import type { ProductSpecFile } from '@platform/conformance-shared/spec-paths';
import { observeCase } from '@platform/gherkin-shared/observed-cases';

type Actions = Readonly<Record<string, () => Promise<void>>>;
type Driver = { events: Actions; observations: Actions };

function required(actions: Actions, label: string) {
  const action = actions[label];
  if (!action) throw new Error('Missing product driver for ' + label);
  return action;
}

const REPO_ROOT = resolve(import.meta.dir, '../../../..');

export async function readProductTrace(name: DrivenRoute) {
  const text = (file: ProductSpecFile) =>
    Bun.file(join(REPO_ROOT, productSpecFile(REPO_ROOT, file))).text();
  return productTrace(
    await text('product.machine.json'),
    await text('journeys.yaml'),
    name
  );
}

export async function playProductRoute(
  world: object,
  name: DrivenRoute,
  driver: Driver
) {
  const trace = await readProductTrace(name);
  for (const step of trace.steps) {
    await required(driver.events, step.event)();
    for (const target of step.targets)
      await required(driver.observations, target)();
  }
  for (const end of trace.endsIn) await required(driver.observations, end)();
  observeCase(world, trace.caseId);
}
