import {
  type AttemptLibrary,
  chooseAttemptOpening,
} from '@libs/game-puzzle-shared-ts/attempt-library';
import { bundledDocumentId } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import type { ContentRevision } from '@libs/game-puzzle-shared-ts/content-types';
import {
  dailyPuzzleIdOf,
  UTC_DAY_MS,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import {
  matchesPackItem,
  shippedPackItems,
  shippedPacks,
} from './content-packs';

export type DailyPuzzle = {
  readonly day: number;
  readonly pack: ContentRevision;
  readonly puzzle: ContentRevision;
};

type DailyChoice = ReturnType<typeof shippedPackItems>[number];

export function dailyPackChoice(
  content: ContentLibrary,
  gameId: string,
  game: Pick<PuzzleContent, 'daily'>,
  day: number
): DailyChoice | null {
  if (game.daily === undefined) return null;
  const puzzleId = dailyPuzzleIdOf(game.daily, day);
  if (puzzleId === null) return null;
  const documentId = bundledDocumentId(gameId, puzzleId);
  return (
    shippedPackItems(shippedPacks(content, gameId)).find(
      (choice) => choice.item.puzzleId === documentId
    ) ?? null
  );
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
