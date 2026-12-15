import {
  GameSessionSetupsAttr,
  ownGameSessionSetup,
} from '@libs/game-session-shared-ts/game-session-setup';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import { type Accessor, createMemo, createSignal } from 'solid-js';

export function useGameSessionPrivateSetup(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  botGame: Accessor<string | null>
) {
  const rules = useTurnGames();
  const random = useRandom();
  // Preview a fleet locally. Opening the board must not reserve a room.
  const preview = createMemo(() => {
    const id = botGame();
    const setup = id === null ? undefined : rules.byId(id).setup;
    if (!setup) return null;
    const [draft, arrange] = createSignal(setup.random(random));
    return {
      draft,
      arrange,
      complete: () => setup.accept(draft()) !== null,
      random: () => arrange(setup.random(random)),
    };
  });
  const setups = useSpaceRoomSelector(GameSessionSetupsAttr.from);
  const setupRules = createMemo(() => {
    const game = current();
    return game === null ? undefined : rules.forPosition(game.fen).setup;
  });
  const own = createMemo((): string | null => {
    const game = current();
    return game === null
      ? null
      : ownGameSessionSetup(GameSessionSetupsAttr(setups()), game, myId());
  });
  const [arranged, setArranged] = createSignal<{
    readonly gameId: string;
    readonly setup: string;
  } | null>(null);
  const draft = createMemo((): string => {
    const choice = arranged();
    return choice !== null && choice.gameId === current()?.id
      ? choice.setup
      : (own() ?? '');
  });
  return {
    preview,
    adopt: (gameId: string, setup: string) => setArranged({ gameId, setup }),
    has: (): boolean => setupRules() !== undefined,
    own,
    draft,
    arrange: (setup: string): void => {
      const id = current()?.id;
      if (id !== undefined) setArranged({ gameId: id, setup });
    },
    complete: (): boolean => setupRules()?.accept(draft()) != null,
    random: (): string | undefined => {
      const drawn = setupRules()?.random(random);
      const id = current()?.id;
      if (drawn === undefined || id === undefined) return undefined;
      setArranged({ gameId: id, setup: drawn });
      return drawn;
    },
  };
}
