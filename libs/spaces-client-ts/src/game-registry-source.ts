import type {
  GameClientDefinition,
  GameDefinition,
} from '@libs/spaces-shared-ts/game';
import { createContext, useContext } from 'solid-js';

export const EnsureGamesLoadedContext = createContext<() => void>(
  () => undefined
);

export function useEnsureGamesLoaded(): () => void {
  return useContext(EnsureGamesLoadedContext);
}

export type GameRegistry = {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
};

export type DeferredGameRegistry = {
  readonly current: () => GameRegistry | null;
  readonly load: () => Promise<GameRegistry>;
  readonly subscribe: (listener: () => void) => () => void;
};

export type GameRegistrySource = GameRegistry | DeferredGameRegistry;

export function isDeferredGameRegistry(
  source: GameRegistrySource
): source is DeferredGameRegistry {
  return 'load' in source;
}

export function createDeferredGameRegistry(
  loadRegistry: () => Promise<GameRegistry>
): DeferredGameRegistry {
  let resolved: GameRegistry | null = null;
  let pending: Promise<GameRegistry> | null = null;
  const listeners = new Set<() => void>();
  const load = (): Promise<GameRegistry> => {
    if (resolved !== null) return Promise.resolve(resolved);
    pending ??= loadRegistry().then(
      (registry) => {
        resolved = registry;
        for (const listener of listeners) listener();
        return registry;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      }
    );
    return pending;
  };
  return {
    current: () => resolved,
    load,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
