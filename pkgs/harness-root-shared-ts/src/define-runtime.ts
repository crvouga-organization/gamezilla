import type { Awaitable } from './awaitable';
import type { Runtime } from './runtime-types';

const RUNTIME_TAG = Symbol.for('dst.RuntimeDef');

export type RuntimeDef = {
  readonly [RUNTIME_TAG]: true;
  readonly name: string;
  readonly default: boolean;
  readonly create: () => Awaitable<Runtime>;
};

export function defineRuntime(def: {
  readonly name: string;
  readonly default?: boolean;
  readonly create: () => Awaitable<Runtime>;
}): RuntimeDef {
  if (!def.name) throw new Error('defineRuntime: name is required');
  return {
    [RUNTIME_TAG]: true,
    name: def.name,
    default: def.default === true,
    create: def.create,
  };
}

export function isRuntimeDef(v: unknown): v is RuntimeDef {
  return (
    typeof v === 'object' &&
    v !== null &&
    RUNTIME_TAG in v &&
    v[RUNTIME_TAG] === true
  );
}
