import type {
  GameClientDefinition,
  GameDefinition,
} from '@libs/spaces-shared-ts/game';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { GameFeedback } from '@pkgs/game-sensory-client-ts/feedback';
import {
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { SpaceRoomModule } from './space-module-context';
import { SPACE_ROOM_COMPOSER } from './space-room-composer';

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

export function GamesBootstrapRuntime(props: {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
  readonly onRuntime: (runtime: LoadedGamesRuntime) => void;
  readonly onCuePort: (port: GameCuePort | undefined) => void;
}): JSX.Element {
  const clock = useClock();
  const random = useRandom();
  const initial = SPACE_ROOM_COMPOSER.peek();
  const [composer, setComposer] = createSignal(initial);
  if (initial === undefined) {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    void SPACE_ROOM_COMPOSER.load().then(
      (loaded) => {
        if (active) setComposer(loaded);
      },
      () => undefined
    );
  }
  const spaceRoomModule = createMemo<SpaceRoomModule | undefined>(() => {
    const loaded = composer();
    if (loaded === undefined) return undefined;
    return loaded.composeSpaceRoomModule(props.games, {
      now: clock.now,
      random,
      authority: false,
    });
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
