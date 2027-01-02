import type { RoomState } from '@platform/room-shared/types';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { HeldGame } from '@product/spaces-shared/game';
import type { SpaceModule } from '@product/spaces-shared/space-module';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, untrack } from 'solid-js';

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

/**
 * Reactive accessor for the current module, for callers that need the
 * module itself in a tracking scope (a memo or an effect's compute
 * function) and then use it imperatively in the effect phase. Reading
 * the context accessor directly in an effect callback is an untracked
 * read, which strict diagnostics report.
 */
export function useSpaceModuleAccessor(): Accessor<
  SpaceRoomModule | undefined
> {
  const read = SpaceModuleContext.useOptional();
  return createMemo(() => read?.());
}

export function useHeldGameOf(): (state: RoomState) => HeldGame | null {
  const read = SpaceModuleContext.useOptional();
  return (state) => read?.()?.heldGame(state) ?? null;
}

export function usePrepareSpaceCommand(): SpaceRoomModule['prepareLocalCommand'] {
  const read = SpaceModuleContext.useOptional();
  return (state, command, now) =>
    read?.()?.prepareLocalCommand(state, command, now) ?? command;
}
