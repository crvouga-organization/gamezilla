import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  type DailyPuzzleGame,
  dailyPuzzleGamesOf,
  type OfferedGame,
} from '@product/game-puzzle-daily-shared/daily-puzzle-games';

export type PuzzleLinkGame = {
  readonly id: string;
  readonly namespace: string;
};

export type PuzzleLinkGames = {
  readonly linked: readonly PuzzleLinkGame[];
  readonly daily: readonly DailyPuzzleGame[];
};

export function puzzleLinkGamesOf(
  turnGames: TurnGames,
  games: readonly OfferedGame[]
): PuzzleLinkGames {
  return {
    linked: turnGames.games.flatMap(({ rules, capabilities }) =>
      capabilities.puzzles === undefined
        ? []
        : [{ id: rules.id, namespace: capabilities.puzzles.namespace }]
    ),
    daily: dailyPuzzleGamesOf(games),
  };
}
