import { gameSessionOutcomeReason } from '@libs/game-session-shared-ts/game-session-outcome';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import type {
  BotDifficulty,
  GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';

export type CoachFacts = {
  readonly game: string;
  readonly family: string;
  readonly level?: BotDifficulty | undefined;
  readonly crowd: boolean;
  readonly reason?: string | undefined;
};

function gameFamily(game: string): string {
  return game.replace(/-(?:\d+|hill)$/, '');
}

function coachFacts(
  game: string,
  table: {
    readonly players: number;
    readonly level?: BotDifficulty | undefined;
    readonly reason?: string | undefined;
  }
): CoachFacts {
  return {
    game,
    family: gameFamily(game),
    crowd: table.players > 2,
    ...(table.level ? { level: table.level } : {}),
    ...(table.reason ? { reason: table.reason } : {}),
  };
}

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
