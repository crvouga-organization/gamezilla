import type { DailyPuzzles } from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';

export type DailyGame = {
  readonly id: string;
  readonly daily: DailyPuzzles;
  readonly source: 'catalogue' | 'packs';
};

export type OfferedGame = {
  readonly id: string;
  readonly puzzleContent?: Pick<PuzzleContent, 'daily'>;
  readonly turnGame?: {
    readonly capabilities: {
      readonly puzzles?: { readonly daily?: DailyPuzzles } | undefined;
    };
  };
};

export function dailyGamesOf(
  games: readonly OfferedGame[]
): readonly DailyGame[] {
  return games.flatMap((game): readonly DailyGame[] => {
    const catalogue = game.turnGame?.capabilities.puzzles?.daily;
    if (catalogue !== undefined)
      return [{ id: game.id, daily: catalogue, source: 'catalogue' }];
    const packs = game.puzzleContent?.daily;
    return packs === undefined
      ? []
      : [{ id: game.id, daily: packs, source: 'packs' }];
  });
}
