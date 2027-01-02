import { useServerNeed } from '@product/app-env-client/server-need';
import { soloGameSession } from '@product/game-session-shared/game-session-local';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import type { Accessor } from 'solid-js';

const SHARED_GAME = 'shared-game';

const always = (): boolean => true;

export function useNeedForPlacedPieces(
  gameId: Accessor<string>,
  active: Accessor<boolean> = always
): void {
  const rules = useTurnGames();
  useServerNeed(
    SHARED_GAME,
    () =>
      active() &&
      rules.games.find((game) => game.rules.id === gameId())?.rules.setup !==
        undefined
  );
}

export function useNeedUnlessPlayedAlone(
  current: Accessor<GameSession | null>
): void {
  const rules = useTurnGames();
  useServerNeed(SHARED_GAME, () => !soloGameSession(current(), rules));
}
