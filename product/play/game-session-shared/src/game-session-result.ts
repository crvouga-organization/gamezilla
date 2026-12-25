import type { Message } from '@platform/message-shared/message';
import type { HandleResult } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { GameSessionsChanged } from './game-session-commands';
import { gameSessionEffects } from './game-session-effects';
import type { GameSessions } from './game-session-state';

export function refuseGameSession(reason: string): HandleResult {
  return { ok: false, error: { type: ROOM_ERROR_TYPE.conflict, reason } };
}

export function changedGameSessions(
  games: GameSessions,
  ctx: GameCommandContext,
  rules: TurnGames,
  change: {
    readonly reason?: string;
    readonly privately?: readonly Message[];
  } = {}
): HandleResult {
  return {
    ok: true,
    events: [
      GameSessionsChanged({
        games,
        commandId: ctx.commandId,
        reason: change.reason ?? '',
      }),
      ...(change.privately ?? []),
    ],
    effects: gameSessionEffects(games.current, rules),
  };
}
