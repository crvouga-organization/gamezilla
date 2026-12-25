import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { Message } from '@platform/message-shared/message';
import type { RoomModule, RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import {
  changeGameSessionAbsence,
  GameSessionAbsenceAttr,
  updateGameSessionStandInPause,
} from './game-session-absence';
import {
  GameSessionAvailabilityChanged,
  GameSessionsChanged,
} from './game-session-commands';
import { gameSessionEffects } from './game-session-effects';
import { soloGameSession } from './game-session-local';
import { expireGameSession } from './game-session-play';
import { gameSessionStandInEffects } from './game-session-stand-in';
import { GameSessionsAttr, gameSessionRemaining } from './game-session-state';

const ns = createAttrNamespace(GAME_PLATFORM_NAMESPACE, 'custom');
export const GameSessionAvailableAttr = ns.boolean(
  'available',
  (value) => value !== false
);

export function createGameSessionAvailabilityChange(
  rules: TurnGames
): NonNullable<
  RoomModule<
    RoomState,
    Message,
    Message,
    string
  >['connections']['availabilityChange']
> {
  return (state, available, now) => {
    if (GameSessionAvailableAttr.from(state) === available) return null;
    const games = GameSessionsAttr.from(state);
    let game = games.current;
    if (
      game !== null &&
      game.status === 'active' &&
      !soloGameSession(game, rules)
    ) {
      game = expireGameSession(game, now, rules);
      if (game.status === 'active')
        game = {
          ...game,
          remaining: gameSessionRemaining(game, now),
          turnStartedAt: available ? now : null,
        };
    }
    const previous = GameSessionAbsenceAttr.from(state);
    const absence = updateGameSessionStandInPause(state, {
      previous,
      absence: changeGameSessionAbsence(state, available, now, previous),
      game,
      now,
    });
    return {
      events: [
        GameSessionAvailabilityChanged({ available, absence }),
        GameSessionsChanged({
          games: { ...games, current: game },
          commandId: `availability:${String(now)}`,
          reason: '',
        }),
      ],
      effects: [
        ...gameSessionEffects(game, rules),
        ...gameSessionStandInEffects(
          { ...state, ...GameSessionAbsenceAttr(absence) },
          game,
          rules
        ),
      ],
    };
  };
}
