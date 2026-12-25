import { useClock } from '@platform/clock-client/solid';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { useRandom } from '@platform/uuid-client/solid';
import { GameFeedback } from '@product/game-sensory-client/feedback';
import type {
  GameClientDefinition,
  GameDefinition,
} from '@product/spaces-shared/game';
import {
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { SpaceRoomModule } from './space-module-context';
import { SPACE_ROOM_COMPOSER, withGameRegistry } from './space-room-composer';

export type LoadedGamesRuntime = {
  readonly spaceRoomModule: SpaceRoomModule | undefined;
  readonly rules: TurnGames;
  readonly presentations: readonly GamePresentation<JSX.Element>[];
};

function CuePortReader(props: {
  readonly onPort: (port: GameCuePort) => void;
}): JSX.Element {
  const port = useGameCuePort();
  props.onPort(port);
  return null;
}

export type SpaceRoomComposerModule = Pick<
  Awaited<ReturnType<(typeof SPACE_ROOM_COMPOSER)['load']>>,
  'composeSpaceRoomModule'
>;

export type SpaceRoomComposerSource = {
  readonly load: () => Promise<SpaceRoomComposerModule>;
  readonly peek: () => SpaceRoomComposerModule | undefined;
};

function useSpaceRoomComposer(
  retryToken: () => number,
  source: SpaceRoomComposerSource
) {
  const [composer, setComposer] = createSignal(source.peek());
  const [attempt, setAttempt] = createSignal(0);
  let loading = false;
  let retryPending = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  createEffect(
    () => ({
      retry: retryToken(),
      attempt: attempt(),
      loaded: composer() !== undefined,
    }),
    ({ loaded }) => {
      if (loaded) return;
      const cached = source.peek();
      if (cached !== undefined) {
        setComposer(cached);
        return;
      }
      if (loading) {
        retryPending = true;
        return;
      }
      loading = true;
      retryPending = false;
      void source.load().then(
        (next) => {
          loading = false;
          retryPending = false;
          if (!disposed) setComposer(next);
        },
        () => {
          loading = false;
          if (!disposed && retryPending) {
            retryPending = false;
            setAttempt((count) => count + 1);
          }
        }
      );
    }
  );
  return composer;
}

export function GamesBootstrapRuntime(props: {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
  readonly retryToken?: number | undefined;
  readonly composer?: SpaceRoomComposerSource | undefined;
  readonly onRuntime: (runtime: LoadedGamesRuntime) => void;
  readonly onCuePort: (port: GameCuePort | undefined) => void;
}): JSX.Element {
  const clock = useClock();
  const random = useRandom();
  const composer = useSpaceRoomComposer(
    () => props.retryToken ?? 0,
    props.composer ?? SPACE_ROOM_COMPOSER
  );
  const spaceRoomModule = createMemo<SpaceRoomModule | undefined>(() => {
    const loaded = composer();
    if (loaded === undefined) return undefined;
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
  createEffect(
    () => ({
      spaceRoomModule: spaceRoomModule(),
      rules: rules(),
      presentations: presentations(),
    }),
    (next) => {
      props.onRuntime(next);
    }
  );
  onCleanup(() => props.onCuePort(undefined));
  return (
    <GameFeedback>
      <CuePortReader onPort={props.onCuePort} />
    </GameFeedback>
  );
}
