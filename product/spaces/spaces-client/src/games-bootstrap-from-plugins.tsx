import { useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { useRandom } from '@platform/uuid-client/solid';
import { GameFeedback } from '@product/game-sensory-client/feedback';
import type {
  GameClientDefinition,
  GameDefinition,
} from '@product/spaces-shared/game';
import type { SpaceModeDefinition } from '@product/spaces-shared/space-mode';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import { GamesRegistryProvider } from './games-registry-context';
import { SpaceModesProvider } from './space-modes-provider';
import type { SpaceRoomModule } from './space-module-context';
import { SpaceModuleProvider } from './space-module-context';
import {
  preloadSpaceRoomComposer,
  SPACE_ROOM_COMPOSER,
  withGameRegistry,
} from './space-room-composer';

export type GamesBootstrapFromPluginsProps = {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
  readonly modes?: readonly SpaceModeDefinition[] | undefined;
  readonly ready?: boolean | undefined;
  readonly children: JSX.Element;
};

function useSpaceRoomComposer(ready: () => boolean) {
  type Composer = NonNullable<ReturnType<typeof SPACE_ROOM_COMPOSER.peek>>;
  const [composer, setComposer] = createSignal<
    Composer | { error: unknown } | undefined
  >(SPACE_ROOM_COMPOSER.peek());
  createSteadyEffect(ready, (ready) => {
    if (!ready) return;
    const cached = SPACE_ROOM_COMPOSER.peek();
    if (cached !== undefined) {
      setComposer(cached);
      return;
    }
    let active = true;
    void preloadSpaceRoomComposer().then(
      (loaded) => {
        if (active) setComposer(loaded);
      },
      (error: unknown) => {
        if (active) setComposer({ error });
      }
    );
    return () => {
      active = false;
    };
  });
  return composer;
}

/**
 * Composition-root component that provides the composed `SpaceModule` and
 * client games registry from an eager or deferred {@link GAME_DEFINITIONS} registry.
 */
export function GamesBootstrapFromPlugins(
  props: GamesBootstrapFromPluginsProps
): JSX.Element {
  const clock = useClock();
  const random = useRandom();
  const composer = useSpaceRoomComposer(() => props.ready !== false);
  const spaceRoomModule = createMemo<SpaceRoomModule | undefined>(() => {
    const loaded = composer();
    if (props.ready === false || loaded === undefined) return undefined;
    if ('error' in loaded) throw loaded.error;
    return withGameRegistry(
      loaded.composeSpaceRoomModule(props.games, {
        now: clock.now,
        random,
        authority: false,
      }),
      props.games
    );
  });
  const rules = createMemo(() =>
    createTurnGames(
      props.games.flatMap((game) =>
        game.registration === undefined ? [] : [game.registration]
      )
    )
  );
  const presentations = createMemo(() =>
    props.clients.flatMap((client) =>
      client.presentation === undefined ? [] : [client.presentation]
    )
  );

  return (
    <SpaceModuleProvider value={spaceRoomModule}>
      <GamesRegistryProvider value={props.clients}>
        <SpaceModesProvider value={props.modes ?? []}>
          <TurnGamesProvider rules={rules()} presentations={presentations()}>
            <GameFeedback>{props.children}</GameFeedback>
          </TurnGamesProvider>
        </SpaceModesProvider>
      </GamesRegistryProvider>
    </SpaceModuleProvider>
  );
}
