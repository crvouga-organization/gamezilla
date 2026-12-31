import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { matchTurnLimit } from '@product/game-matchmaking-shared/match-turn-limit';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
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
    online: () => match.data.participant() && sync.status().online,
    turnLimited: () => {
      const game = match.data.current();
      return game !== null && matchTurnLimit(game, rules) !== null;
    },
    initialDelayMs: () => settleLeadDelayMs(match.data.current(), myId()),
    settle: match.controls.settle,
    refresh: () => sync.refreshQueries('changed'),
  });
}
