import { present } from '@platform/assert-shared/present';
import { IncompatibleReplay } from '@platform/deterministic-scenario-shared/replay';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  ScenarioContext,
  WorldStep,
} from '@platform/gherkin-shared/registry';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import type { SystemCore } from '@platform/test-runtime-shared/registry';
import {
  attachSystemRegistry,
  getSystemRegistry,
} from '@platform/test-runtime-shared/registry';
import type { ProductSystem } from './define-product-system';
import { commandName, EXAMPLE_SETUP, exampleId } from './feature-targets';
import type { ProductHarness } from './harness';
import { resolveHarnessMode } from './mode';
import { ensureNodeLocalStoragePolyfill } from './node-local-storage-polyfill';
import type { OpenHarness } from './open-harness';
import { prepareOpenHarness } from './open-harness';
import { productInvariants } from './product-invariants';
import type { HarnessWorld } from './spec-world';

type SpecSystem = ProductSystem & {
  readonly afterScenario?: Action<ProductHarness>;
};

export type HarnessBinding = {
  readonly system: SpecSystem;
  readonly extend?: (world: HarnessWorld) => object;
  readonly matches?: (ctx: ScenarioContext) => boolean;
  readonly observe?: () => () => void;
};

export function harnessWorld(
  s: OpenHarness,
  ctx: ScenarioContext,
  { extend }: HarnessBinding
): HarnessWorld {
  const world: HarnessWorld = { s, ctx, memo: new Map() };
  return Object.assign(world, extend?.(world));
}

const STEP_KIND_KEY = 'scenario-step-kind';

export function settingUp(w: HarnessWorld): boolean {
  return w.memo.get(STEP_KIND_KEY) === 'Given';
}

export function runHarnessStep(world: HarnessWorld, step: WorldStep) {
  const keyword = step.keyword.trim();
  if (['Given', 'When', 'Then'].includes(keyword))
    world.memo.set(STEP_KIND_KEY, keyword);
  return step.run(world);
}

type BoundWorld = {
  readonly world: HarnessWorld;
  readonly clean: () => Promise<void>;
};

function exampleSystem(
  { system, observe }: HarnessBinding,
  opened: WeakMap<ProductHarness, BoundWorld>
): SystemCore<ProductHarness, unknown> {
  const app: SystemCore<ProductHarness, unknown> = {
    ...system,
    create: async (session) => {
      if (resolveHarnessMode() !== 'fast')
        throw new IncompatibleReplay(
          'application examples require the in-process host'
        );
      ensureNodeLocalStoragePolyfill();
      const finish = observe?.();
      let surface: ProductHarness | undefined;
      session.onDispose(() =>
        surface === undefined ? undefined : opened.get(surface)?.clean()
      );
      try {
        surface = await system.create(session, undefined);
        return surface;
      } finally {
        if (finish !== undefined) session.onDispose(finish);
      }
    },
  };
  attachSystemRegistry(app, getSystemRegistry(system));
  return app;
}

function prepareWorld(
  binding: HarnessBinding,
  ctx: ScenarioContext,
  opened: WeakMap<ProductHarness, BoundWorld>
) {
  const { afterScenario } = binding.system;
  return async (run: OpenHarness) => {
    await prepareOpenHarness(run);
    const surface = await run.read((s) => s);
    let cleaned = false;
    opened.set(surface, {
      world: harnessWorld(run, ctx, binding),
      clean: async () => {
        if (cleaned || afterScenario === undefined) return;
        cleaned = true;
        await run.apply(afterScenario);
      },
    });
  };
}

export function harnessExample(
  binding: HarnessBinding,
  ctx: ScenarioContext,
  steps: readonly WorldStep[]
) {
  const opened = new WeakMap<ProductHarness, BoundWorld>();
  const current = (s: ProductHarness) =>
    present(opened.get(s), 'a prepared application example');
  const commands = new Map(
    steps.map((step, index) => [
      step,
      defineAction<ProductHarness>({
        name: commandName(step, index),
        pool: false,
        act: (surface) => runHarnessStep(current(surface).world, step),
      }),
    ])
  );
  const app = exampleSystem(binding, opened);
  const target = systemTarget<ProductHarness>({
    id: exampleId(ctx, steps),
    title: ctx.scenarioName,
    sources: [ctx.packageName.replace(/^@/, '')],
    domain: 'ui',
    mechanisms: ['invariant'],
    simulation:
      'The real app runs in a Solid DOM with in-process services and virtual time. Browser layout and external providers require a live host.',
    system: app,
    runtimes: { 'in-process': 'in-process' },
    invariants: productInvariants(app),
    actions: [...commands.values()],
    accepts: ({ args }) => args.length === 0,
    prepare: prepareWorld(binding, ctx, opened),
    settle: ({ surface }) => current(surface).clean(),
    observe: ({ actors, harness }) => ({
      devices: [...actors.keys()],
      servers: harness.serverIds().length,
    }),
    maxSteps: steps.length,
  });
  return {
    target,
    async open() {
      const script = await target.open(EXAMPLE_SETUP);
      const world = await script.read((surface) => current(surface).world);
      return {
        world,
        script,
        apply: (step: WorldStep) =>
          script.apply(
            present(commands.get(step), 'a registered feature step')
          ),
      };
    },
  };
}
