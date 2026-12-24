import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { matchTurnLimit } from '@libs/game-matchmaking-shared-ts/match-turn-limit';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { settleLeadDelayMs, useDeadlineSettle } from './use-deadline-settle';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';

export function useGameDeadline(match: {
  readonly data: MultiplayerData;
  readonly controls: MultiplayerControlsModel;
}): void {
  const sync = useSyncEngine();
  const rules = useTurnGames();
  const myId = useMyId();
  useDeadlineSettle({
    game: match.data.current,
    stored: match.data.stored,
    online: () => sync.status().online,
    turnLimited: () => {
      const game = match.data.current();
      return game !== null && matchTurnLimit(game, rules) !== null;
    },
    initialDelayMs: () => settleLeadDelayMs(match.data.current(), myId()),
    settle: match.controls.settle,
    refresh: sync.refreshQueries,
  });
}
