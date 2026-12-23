import { matchTurnLimit } from '@product/game-matchmaking-shared/match-turn-limit';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useTurnGames } from '@platform/turn-game-client/turn-games-context';
import { useDeadlineSettle } from './use-deadline-settle';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';

export function useGameDeadline(match: {
  readonly data: MultiplayerData;
  readonly controls: MultiplayerControlsModel;
}): void {
  const sync = useSyncEngine();
  const rules = useTurnGames();
  useDeadlineSettle({
    game: match.data.current,
    stored: match.data.stored,
    online: () => sync.status().online,
    turnLimited: () => {
      const game = match.data.current();
      return game !== null && matchTurnLimit(game, rules) !== null;
    },
    settle: match.controls.settle,
    refresh: sync.refreshQueries,
  });
}
