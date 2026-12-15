import { gameSessionOutcomeReason } from '@libs/game-session-shared-ts/game-session-outcome';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import {
  type CompanionFacts,
  companionFacts,
} from '@pkgs/game-companion-shared-ts/companion-session';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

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
