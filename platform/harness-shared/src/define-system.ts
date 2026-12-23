import type { Awaitable } from './awaitable';
import { buildRegistry } from './build-registry';
import type { Observer } from './checkpoint';
import type { RuntimeDef } from './define-runtime';
import type { CatalogAction, CatalogProperty } from './effect';
import { SYSTEM_TAG } from './effect';
import type { Gen } from './gen';
import type { SystemCore } from './registry';
import { attachSystemRegistry } from './registry';
import type { RunOptions } from './run';
import type { Run } from './run-types';
import type { Session } from './runtime-types';

export type System<S, Args = void> = SystemCore<S, Args> & {
  run(opts: RunOptions<S, Args>): Promise<Run<S>>;
};

export function defineSystem<S, Args = void>(def: {
  readonly name: string;
  readonly create: (session: Session, args: Args) => Awaitable<S>;
  readonly args?: Args;
  readonly sample?: () => Gen<Args>;
  readonly runtimes: readonly RuntimeDef[];
  readonly observe?: Observer<S>;
  readonly actions?: readonly CatalogAction<S>[];
  readonly properties?: readonly CatalogProperty<S>[];
}): System<S, Args> {
  if (!def.name) throw new Error('defineSystem: name is required');

  const registry = buildRegistry({
    name: def.name,
    runtimes: def.runtimes,
    actions: def.actions ?? [],
    properties: def.properties ?? [],
  });

  const system = {
    [SYSTEM_TAG]: true as const,
    name: def.name,
    create: def.create,
    observe: def.observe,
    args: def.args,
    sample: def.sample,
    async run(opts: RunOptions<S, Args>): Promise<Run<S>> {
      const { run } = await import('./run');
      return run(system, opts);
    },
  } satisfies System<S, Args>;

  attachSystemRegistry(system, registry);
  return system;
}
