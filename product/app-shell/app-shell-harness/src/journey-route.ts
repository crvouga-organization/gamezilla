// @io-wall-ok filesystem
import { expect } from 'bun:test';
import {
  type DrivenRoute,
  productRouteFeatures,
  productTrace,
} from '@product/test-world-harness/product-journey';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { observeCase } from '@platform/gherkin-shared/observed-cases';

export type AppWorld = HarnessWorld & JourneyWorld;
type Verify = () => Promise<void>;
export type Transition = readonly [
  event: string,
  targets: readonly string[],
  exerciseAndObserve: Verify,
];
export function via(
  event: string,
  target: string | readonly string[],
  exercise: Verify
): Transition {
  return [event, typeof target === 'string' ? [target] : target, exercise];
}

export type Path = { steps: Transition[]; ends: Record<string, Verify> };
type Setup = (w: AppWorld) => Promise<Path>;
type Pending = { name: DrivenRoute; verify: Verify };
const pending = new WeakMap<AppWorld, Pending>();

export async function start(w: AppWorld, name: DrivenRoute, setup: Setup) {
  const dir = import.meta.dir + '/../../../specs/';
  expect(w.ctx.featureUri).toBe(productRouteFeatures[name]);
  const title =
    name === 'Puzzle import refuses a silent failure'
      ? 'The team can recover when adding puzzles fails'
      : name;
  expect(w.ctx.scenarioName).toBe(title);
  const trace = productTrace(
    await Bun.file(dir + 'product.machine.json').text(),
    await Bun.file(dir + 'journeys.yaml').text(),
    name
  );
  const driver = await setup(w);
  expect(driver.steps.map(([event, targets]) => ({ event, targets }))).toEqual(
    trace.steps
  );
  expect(Object.keys(driver.ends).sort()).toEqual([...trace.endsIn].sort());
  for (const [event, targets, exercise] of driver.steps) {
    try {
      await exercise();
    } catch (cause) {
      throw new Error(
        name +
          ' / ' +
          event +
          ' → ' +
          targets.join(', ') +
          ': ' +
          String(cause),
        { cause }
      );
    }
  }
  pending.set(w, {
    name,
    verify: async () => {
      for (const target of trace.endsIn) {
        const observe = driver.ends[target];
        if (!observe) throw new Error('Missing observation of ' + target);
        await observe();
      }
      observeCase(w, trace.caseId);
    },
  });
}

export async function finish(w: AppWorld, name: DrivenRoute) {
  const run = pending.get(w);
  if (!run || run.name !== name)
    throw new Error('No matching product run for ' + name);
  pending.delete(w);
  await run.verify();
}
