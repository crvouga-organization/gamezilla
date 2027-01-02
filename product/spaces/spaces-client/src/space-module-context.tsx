import type { RoomState } from '@platform/room-shared/types';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { HeldGame } from '@product/spaces-shared/game';
import type { SpaceModule } from '@product/spaces-shared/space-module';
import type { JSX } from '@solidjs/web';
import { type Accessor, untrack } from 'solid-js';

export type SpaceRoomModule = SpaceModule & { readonly gameRegistry?: string };

const SpaceModuleContext =
  defineContext<Accessor<SpaceRoomModule | undefined>>('SpaceModule');

export type SpaceModuleProviderProps = {
  /** Composed `SpaceModule`, built by the composition root via `createSpaceModule(name, games)`. */
  readonly value: SpaceRoomModule | Accessor<SpaceRoomModule | undefined>;
  readonly children: JSX.Element;
};

/**
 * Provides the composed `SpaceModule` to every component that needs to open
 * a {@link Room}. Mount at the composition root with the constructed module:
 *
 * ```tsx
 * <SpaceModuleProvider value={createSpaceModule(name, [chessGameShared])}>
 *   ...
 * </SpaceModuleProvider>
 * ```
 *
 * Keeps `@product/spaces-client` ignorant of any specific game and lets the
 * composition root own the full game registry.
 */
export function SpaceModuleProvider(
  props: SpaceModuleProviderProps
): JSX.Element {
  const read: Accessor<SpaceRoomModule | undefined> = () =>
    typeof props.value === 'function' ? props.value() : props.value;
  return (
    <SpaceModuleContext.Provider value={read}>
      {props.children}
    </SpaceModuleContext.Provider>
  );
}

export function useSpaceModule(): SpaceRoomModule {
  const current = untrack(SpaceModuleContext.use());
  if (current === undefined) {
    throw new Error('SpaceModule is not loaded yet');
  }
  return current;
}

export function useOptionalSpaceModule(): SpaceRoomModule | undefined {
  return SpaceModuleContext.useOptional()?.();
}

export function useSpaceModuleReady(): Accessor<boolean> {
  const read = SpaceModuleContext.useOptional();
  return () => read?.() !== undefined;
}

export function useHeldGameOf(): (state: RoomState) => HeldGame | null {
  const read = SpaceModuleContext.useOptional();
  return (state) => read?.()?.heldGame(state) ?? null;
}

/**
 * The held-game check as a tracked value. Read it where reads are tracked, such
 * as an effect's compute function, and call the result anywhere: it holds the
 * module it was read with, and a module that loads later gives a new one.
 */
export function useHeldGameReader(): Accessor<
  (state: RoomState) => HeldGame | null
> {
  const read = SpaceModuleContext.useOptional();
  return () => {
    const current = read?.();
    return (state) => current?.heldGame(state) ?? null;
  };
}

export function usePrepareSpaceCommand(): SpaceRoomModule['prepareLocalCommand'] {
  const read = SpaceModuleContext.useOptional();
  return (state, command, now) =>
    read?.()?.prepareLocalCommand(state, command, now) ?? command;
}
