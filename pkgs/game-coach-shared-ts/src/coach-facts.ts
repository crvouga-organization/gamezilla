import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';

export type CoachFacts = {
  readonly game: string;
  readonly family: string;
  readonly level?: BotDifficulty | undefined;
  readonly crowd: boolean;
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
