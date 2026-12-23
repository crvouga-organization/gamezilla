import type { GameClientDefinition } from '@libs/spaces-shared-ts/game';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  type ParentProps,
  useContext,
} from 'solid-js';

const GamesRegistryContext = createContext<
  Accessor<readonly GameClientDefinition[]>
>(() => []);

export type GamesRegistryProviderProps = {
  /** Game client definitions, registered at the composition root. */
  readonly value:
    | readonly GameClientDefinition[]
    | Accessor<readonly GameClientDefinition[]>;
  readonly children: JSX.Element;
};

function readRegistryValue(
  value:
    | readonly GameClientDefinition[]
    | Accessor<readonly GameClientDefinition[]>
): readonly GameClientDefinition[] {
  return typeof value === 'function' ? value() : value;
}

function liveGamesRegistry(
  read: Accessor<readonly GameClientDefinition[]>
): readonly GameClientDefinition[] {
  return new Proxy<readonly GameClientDefinition[]>([], {
    get(_target, prop) {
      const current = read();
      if (prop === Symbol.iterator) {
        return () => current[Symbol.iterator]();
      }
      const value: unknown = Reflect.get(current, prop, current);
      return value;
    },
    has(_target, prop) {
      return Reflect.has(read(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(read());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(read(), prop);
    },
  });
}

/**
 * Provides the set of games available inside a space. Wrap the app shell
 * once at the composition root (`apps/product-client-ts/src/app.tsx`) — the
 * spaces UI then reads the registry without `@libs/spaces` knowing
 * anything about specific games.
 */
export function GamesRegistryProvider(
  props: ParentProps<GamesRegistryProviderProps>
): JSX.Element {
  const value = createMemo(() => readRegistryValue(props.value));
  return (
    <GamesRegistryContext value={value}>{props.children}</GamesRegistryContext>
  );
}

export function useGamesRegistry(): readonly GameClientDefinition[] {
  return liveGamesRegistry(useContext(GamesRegistryContext));
}
