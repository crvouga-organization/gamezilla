import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  ScenarioContext,
  WorldLifecycle,
  WorldStep,
} from '@pkgs/gherkin-shared-ts/registry';
import { setWorld } from '@pkgs/gherkin-shared-ts/registry';
import { registerFeatureTarget } from './feature-targets';
import { resolveHarnessMode } from './mode';
import { type OpenHarness, openHarness } from './open-harness';
import {
  type HarnessBinding,
  harnessExample,
  harnessWorld,
  runHarnessStep,
} from './spec-target';
import { traceCalls } from './trace-calls';

export { settingUp } from './spec-target';

export type HarnessWorld = {
  readonly s: OpenHarness;
  readonly ctx: ScenarioContext;
  readonly memo: Map<string, unknown>;
};

export function signedInAccountKey(actor: string): string {
  return `signed-in-account:${actor}`;
}

function guestKey(actor: string): string {
  return `guest:${actor}`;
}

export function rememberGuest(
  w: Pick<HarnessWorld, 'memo'>,
  actor: string
): void {
  w.memo.set(guestKey(actor), true);
}

export function isScenarioGuest(
  w: Pick<HarnessWorld, 'memo'>,
  actor: string
): boolean {
  return w.memo.get(guestKey(actor)) === true;
}

export function remember<T>(w: HarnessWorld, key: string, value: T): T {
  w.memo.set(key, value);
  return value;
}

export function recall(w: HarnessWorld, key: string): unknown {
  if (!w.memo.has(key)) {
    throw new Error(`no earlier step remembered "${key}"`);
  }
  return w.memo.get(key);
}

type Session = AsyncDisposable & {
  readonly calls: readonly string[];
  readonly apply: (step: WorldStep) => Promise<void>;
};

async function openLiveWorld(binding: HarnessBinding, ctx: ScenarioContext) {
  const finish = binding.observe?.();
  const calls: string[] = [];
  let run: OpenHarness;
  try {
    run = await openHarness(binding.system);
  } catch (cause) {
    checkDiagnostics(finish, cause);
  }
  const world = harnessWorld(traceCalls(run, calls), ctx, binding);
  const session: Session = {
    calls,
    apply: (step) => runHarnessStep(world, step),
    async [Symbol.asyncDispose]() {
      try {
        try {
          if (binding.system.afterScenario !== undefined)
            await run.apply(binding.system.afterScenario);
        } finally {
          await run[Symbol.asyncDispose]();
        }
      } catch (cause) {
        checkDiagnostics(finish, cause);
      }
      finish?.();
    },
  };
  return { world, session };
}

function checkDiagnostics(
  finish: (() => void) | undefined,
  cause: unknown
): never {
  try {
    finish?.();
  } catch (diagnostic) {
    throw new AggregateError(
      [cause, diagnostic],
      'Runtime scenario and Solid diagnostics both failed',
      { cause }
    );
  }
  throw cause;
}

function harnessLifecycle(
  binding: HarnessBinding
): WorldLifecycle<HarnessWorld> {
  const sessions = new WeakMap<HarnessWorld, Session>();
  const session = (w: HarnessWorld) =>
    present(sessions.get(w), 'an open application world');
  return {
    ...(binding.matches === undefined ? {} : { matches: binding.matches }),
    create: async (ctx, steps) => {
      if (resolveHarnessMode() !== 'fast') {
        const live = await openLiveWorld(binding, ctx);
        sessions.set(live.world, live.session);
        return live.world;
      }
      const { world, script, apply } = await harnessExample(
        binding,
        ctx,
        steps
      ).open();
      sessions.set(world, {
        calls: [],
        apply,
        [Symbol.asyncDispose]: () => script[Symbol.asyncDispose](),
      });
      return world;
    },
    dispose: async (world) => session(world)[Symbol.asyncDispose](),
    calls: (world) => session(world).calls,
    record: (world, step) => session(world).apply(step),
  };
}

export function useHarnessWorld(binding: HarnessBinding): void {
  const lifecycle = harnessLifecycle(binding);
  registerFeatureTarget(
    lifecycle,
    (ctx, steps) => harnessExample(binding, ctx, steps).target
  );
  setWorld(lifecycle);
}
