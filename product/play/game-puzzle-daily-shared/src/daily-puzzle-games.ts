import type { DailyPuzzles } from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type { PuzzleSource } from '@platform/turn-game-shared/puzzle-modes';

export type DailyPuzzleGame = {
  readonly id: string;
  readonly daily: DailyPuzzles;
  readonly source: PuzzleSource;
};

export type OfferedGame = {
  readonly id: string;
  readonly puzzlePacks?: Pick<PuzzlePacks, 'daily'>;
  readonly turnGame?: {
    readonly capabilities: {
      readonly puzzles?: { readonly daily?: DailyPuzzles } | undefined;
    };
  };
};

export function dailyPuzzleGameOf(game: OfferedGame): DailyPuzzleGame | null {
  const feed = game.turnGame?.capabilities.puzzles?.daily;
  if (feed !== undefined)
    return { id: game.id, daily: feed, source: 'puzzle-feed' };
  const packs = game.puzzlePacks?.daily;
  return packs === undefined
    ? null
    : { id: game.id, daily: packs, source: 'puzzle-packs' };
}

export function dailyPuzzleGamesOf(
  games: readonly OfferedGame[]
): readonly DailyPuzzleGame[] {
  return games.flatMap((game) => dailyPuzzleGameOf(game) ?? []);
}
