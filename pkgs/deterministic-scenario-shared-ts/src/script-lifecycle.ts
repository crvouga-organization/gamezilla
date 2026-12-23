import fc from 'fast-check';
import { scenarioReplay } from './replay';
import type { ScenarioSetup } from './scenario';
import { ScenarioError, type SystemScript } from './system-script';

type Script = Pick<SystemScript<never>, 'finish' | typeof Symbol.asyncDispose>;

export function scriptLifecycle<
  C extends { readonly testId: string },
  W extends Script | { readonly s: Script },
>(create: (context: C) => Promise<W>) {
  const evidence = new WeakMap<W, readonly string[]>();
  const script = (world: Script | { readonly s: Script }): Script =>
    's' in world ? world.s : world;
  return {
    create,
    calls: (world: W) => evidence.get(world) ?? [],
    async failed(world: W, cause: unknown) {
      if (cause instanceof ScenarioError) return;
      const { scenario, failure } = await script(world).finish();
      const replay = scenarioReplay(scenario, failure?.fingerprint ?? null);
      evidence.set(world, [
        JSON.stringify(replay),
        ...(failure === null ? [] : [failure.message]),
      ]);
    },
    dispose: (world: W) => script(world)[Symbol.asyncDispose](),
  };
}

export function exampleSetup(
  testId: string,
  input: ScenarioSetup['input'] = null
): ScenarioSetup {
  return {
    fidelity: 'in-process',
    seed: fc.hash(testId) >>> 0,
    input,
    network: null,
    decisions: null,
  };
}
