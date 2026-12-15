import { gameSessionOutcomeReason } from '@libs/game-session-shared-ts/game-session-outcome';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import {
  type CoachFacts,
  coachFacts,
} from '@pkgs/game-coach-shared-ts/coach-session';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

export function sessionCoachFacts(
  game: GameSession,
  side: GameSide | null,
  id: string
): CoachFacts {
  const rival = game.sides.find(
    (other) => other !== side && game[other].kind === 'bot'
  );
  return coachFacts(id, {
    players: game.sides.length,
    level: rival ? game.difficulty[rival] : undefined,
    reason:
      game.status === 'completed'
        ? game.outcomeReason || gameSessionOutcomeReason(game.outcome)
        : undefined,
  });
}
