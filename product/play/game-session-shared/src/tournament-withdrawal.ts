import type { RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { recordWithdrawal, shortRoster } from './arena-membership';
import { competitiveGame, tournamentResults } from './competition-results';
import { GameSessionsAttr } from './game-session-state';
import type { Tournament } from './space-tournament';

export function withdrawEntrant(
  state: RoomState,
  entry: Tournament,
  ctx: Pick<GameCommandContext, 'identity' | 'ts'>,
  rules: TurnGames
) {
  const update = recordWithdrawal(state, entry, ctx.identity, ctx.ts);
  if (!update || entry.format === 'arena') return update;
  if (
    shortRoster(entry) ||
    tournamentResults(entry, GameSessionsAttr.from(state), (fen) =>
      competitiveGame(rules, fen)
    ).finished
  )
    return null;
  return update;
}
