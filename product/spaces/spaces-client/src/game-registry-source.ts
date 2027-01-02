import { createArrival } from '@platform/async-client/live-read';
import { unlistedModule } from '@platform/async-shared/deferred';
import { perStart } from '@platform/cache-shared/fresh-start';
import type { CapabilityMap } from '@product/spaces-shared/capability';
import type {
  GameClientAction,
  GameClientDefinition,
  GameClientMode,
  GameDefinition,
} from '@product/spaces-shared/game';
import type { SpaceModeDefinition } from '@product/spaces-shared/space-mode';
import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';

export type GameOutline = {
  readonly id: string;
  readonly title: string;
  readonly players?: number | undefined;
  readonly bots: boolean;
  readonly family?: string | undefined;
  readonly mode?: GameClientMode | undefined;
  readonly actions?: readonly GameClientAction[] | undefined;
  readonly capabilities?: CapabilityMap | undefined;
  readonly offlineDisabledModes?: ReadonlySet<string> | undefined;
  readonly preloadMenu?: (() => Promise<unknown>) | undefined;
};

export const GameOutlinesContext = createContext<readonly GameOutline[]>([]);

export function useGameOutlines(): readonly GameOutline[] {
  return useContext(GameOutlinesContext);
}

export const EnsureGamesLoadedContext = createContext<() => void>(
  () => undefined
);

export function useEnsureGamesLoaded(): () => void {
  return useContext(EnsureGamesLoadedContext);
}

export type GameRegistry = {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
  readonly modes?: readonly SpaceModeDefinition[] | undefined;
};

export type DeferredGameRegistry<Games extends GameRegistry = GameRegistry> = {
  readonly current: () => Games | null;
  readonly load: () => Promise<Games>;
  readonly subscribe: (listener: () => void) => () => void;
};

export type GameRegistrySource = GameRegistry | DeferredGameRegistry;

export function isDeferredGameRegistry(
  source: GameRegistrySource
): source is DeferredGameRegistry {
  return 'load' in source;
}

export function createDeferredGameRegistry<Games extends GameRegistry>(
  loadRegistry: () => Promise<Games>
): DeferredGameRegistry<Games> {
  const part = unlistedModule(loadRegistry);
  const announced = perStart(() => new Set<GameRegistry>());
  const listeners = new Set<() => void>();
  const announce = (registry: GameRegistry): void => {
    if (announced().has(registry)) return;
    announced().add(registry);
    for (const listener of listeners) listener();
  };
  return {
    current: () => part.peek() ?? null,
    load: async () => {
      const registry = await part.load();
      announce(registry);
      return registry;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useGamesOnRequest(
  source: DeferredGameRegistry,
  load: () => Promise<GameRegistry> = source.load
): { readonly requests: Accessor<number>; readonly request: () => void } {
  const [requests, setRequests] = createSignal(0);
  createArrival<GameRegistry>(
    { load, peek: () => source.current() ?? undefined },
    { wanted: () => requests() > 0, hurry: requests }
  );
  return {
    requests,
    request: () => void setRequests((count) => count + 1),
  };
}
