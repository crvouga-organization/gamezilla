import { gameSessionOutcomeReason } from '@product/game-session-shared/game-session-outcome';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import {
  type CompanionFacts,
  companionFacts,
} from '@platform/game-companion-shared/companion-session';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

export function sessionCompanionFacts(
  game: GameSession,
  side: GameSide | null,
  id: string
): CompanionFacts {
  const rival = game.sides.find(
    (other) => other !== side && game[other].kind === 'bot'
  );
  return companionFacts(id, {
    players: game.sides.length,
    level: rival ? game.difficulty[rival] : undefined,
    reason:
      game.status === 'completed'
        ? game.outcomeReason || gameSessionOutcomeReason(game.outcome)
        : undefined,
  });
}
