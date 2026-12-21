import {
  GameSessionSetupsAttr,
  ownGameSessionSetup,
} from '@libs/game-session-shared-ts/game-session-setup';
import {
  type GameSession,
  gameSessionAwaitingSetup,
  gameSessionPersonSide,
  gameSessionSetupReadySides,
} from '@libs/game-session-shared-ts/game-session-state';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import { type Accessor, createMemo, createSignal } from 'solid-js';

function draftForGame(
  confirmed: string | null,
  choice: Arrangement | null,
  gameId: string | undefined
): string {
  if (confirmed !== null) return confirmed;
  return choice !== null && choice.gameId === gameId ? choice.setup : '';
}

export function useGameSessionPrivateSetup(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
) {
  const rules = useTurnGames();
  const random = useRandom();
  const setups = useSpaceRoomSelector(GameSessionSetupsAttr.from);
  const setupRules = createMemo(() => {
    const game = current();
    return game === null ? undefined : rules.forPosition(game.fen).setup;
  });
  const side = createMemo(() => {
    const game = current();
    return game === null ? null : gameSessionPersonSide(game, myId());
  });
  const own = createMemo((): string | null => {
    const game = current();
    return game === null
      ? null
      : ownGameSessionSetup(GameSessionSetupsAttr(setups()), game, myId());
  });
  const [arranged, setArranged] = createSignal<Arrangement | null>(null);
  const draft = createMemo(() =>
    draftForGame(own(), arranged(), current()?.id)
  );
  const awaiting = createMemo(() => {
    const game = current();
    return game !== null && gameSessionAwaitingSetup(game);
  });
  const ready = (which: GameSide): boolean => {
    const game = current();
    return game !== null && gameSessionSetupReadySides(game).includes(which);
  };
  const choosing = createMemo(() => {
    const mine = side();
    return awaiting() && mine !== null && !ready(mine);
  });
  return {
    has: (): boolean => setupRules() !== undefined,
    awaiting,
    choosing,
    ready,
    own,
    draft,
    arrange: (setup: string): void => {
      const id = current()?.id;
      if (id !== undefined) setArranged({ gameId: id, setup });
    },
    complete: (): boolean =>
      setupRules()?.accept(draft(), current()?.fen) != null,
    random: (): string | undefined => {
      const drawn = setupRules()?.random(random, current()?.fen);
      const id = current()?.id;
      if (drawn === undefined || id === undefined) return undefined;
      setArranged({ gameId: id, setup: drawn });
      return drawn;
    },
  };
}

type Arrangement = { readonly gameId: string; readonly setup: string };
