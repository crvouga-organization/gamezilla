import {
  dailyPuzzleIdOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import {
  type AttemptLibrary,
  chooseAttemptOpening,
} from '@product/game-puzzle-shared/attempt-library';
import { bundledDocumentId } from '@product/game-puzzle-shared/bundled-content';
import type { ContentLibrary } from '@product/game-puzzle-shared/content-library';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import {
  matchesPackItem,
  type ShippedPackItem,
  shippedPackItems,
  shippedPacks,
} from './content-packs';

export type DailyPuzzle = {
  readonly day: number;
  readonly pack: ContentRevision;
  readonly puzzle: ContentRevision;
};

export function dailyPackChoice(
  content: ContentLibrary,
  gameId: string,
  game: Pick<PuzzleContent, 'daily'>,
  day: number
): ShippedPackItem | null {
  if (game.daily === undefined) return null;
  const puzzleId = dailyPuzzleIdOf(game.daily, day);
  if (puzzleId === null) return null;
  const documentId = bundledDocumentId(gameId, puzzleId);
  for (const choice of shippedPackItems(shippedPacks(content, gameId))) {
    if (choice.item.puzzleId === documentId) return choice;
  }
  return null;
}

export function dailyPackPuzzle(
  content: ContentLibrary,
  gameId: string,
  game: PuzzleContent,
  day: number
): DailyPuzzle | null {
  const choice = dailyPackChoice(content, gameId, game, day);
  if (choice === null) return null;
  const puzzle = content.revisions.find(
    (row) => row.id === choice.item.revisionId
  );
  return matchesPackItem(choice, puzzle, game) &&
    game.rules.validateDefinition(puzzle.definition).valid
    ? { day, pack: choice.pack, puzzle }
    : null;
}

export function dailyTriesFrom(day: number): number {
  return day * UTC_DAY_MS;
}

export function dailyPackResumes(
  daily: DailyPuzzle,
  content: ContentLibrary,
  play: AttemptLibrary,
  game: PuzzleContent
): boolean {
  return (
    chooseAttemptOpening({
      content,
      play,
      game,
      revisionId: daily.puzzle.id,
      packRevisionId: daily.pack.id,
      startedFrom: dailyTriesFrom(daily.day),
    }).kind === 'resume'
  );
}
