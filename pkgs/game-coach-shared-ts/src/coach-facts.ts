import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';

/** What the coach knows about the game being played, for choosing its words. */
export type CoachFacts = {
  /** The exact game, variant included, such as `quoridor-hill`. */
  readonly game: string;
  /** The game without its variant, such as `quoridor`. */
  readonly family: string;
  /** The bot's level, in a game against one. */
  readonly level?: BotDifficulty | undefined;
  /** More than two players at the table. */
  readonly crowd: boolean;
  /** How a finished game ended, such as `checkmate`. */
  readonly reason?: string | undefined;
};

export function gameFamily(game: string): string {
  return game.replace(/-(?:\d+|hill)$/, '');
}

export function coachFacts(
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
