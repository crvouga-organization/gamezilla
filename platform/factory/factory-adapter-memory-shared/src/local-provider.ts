import { isObjectValue } from '@platform/factory-shared/checked-shape';
import type { Provider } from '@platform/factory-shared/provider';
import {
  emptyState,
  type MemoryState,
  memoryProvider,
} from './memory-provider';

export type Store = {
  readonly read: () => string | undefined;
  readonly write: (text: string) => void;
};

function load(text: string | undefined): MemoryState {
  const blank = emptyState();
  if (text === undefined) return blank;
  const saved: unknown = JSON.parse(text);
  if (!isObjectValue(saved))
    throw new Error('The local factory state has an unknown shape');
  return Object.assign(blank, saved);
}

export function localProvider(
  store: Store,
  now: () => string,
  pipeline: string
): Provider {
  const state = load(store.read());
  const world = memoryProvider(
    state,
    () => store.write(`${JSON.stringify(state, null, 2)}\n`),
    now,
    pipeline
  );
  return { ...world, name: 'local' };
}
