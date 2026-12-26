import {
  dailyPuzzleIdOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  type AttemptLibrary,
  chooseAttemptOpening,
} from '@product/game-puzzle-shared/attempt-library';
import { bundledDocumentId } from '@product/game-puzzle-shared/bundled-content';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import {
  matchesPackItem,
  type ShippedPackItem,
  shippedPackItems,
  shippedPacks,
} from './puzzle-packs';

export type PuzzlePackDaily = {
  readonly day: number;
  readonly pack: ContentRevision;
  readonly puzzle: ContentRevision;
};

export function puzzlePackDailyChoice(
  content: PuzzlePacksLibrary,
  gameId: string,
  game: Pick<PuzzlePacks, 'daily'>,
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

export function puzzlePackDailyPick(
  content: PuzzlePacksLibrary,
  gameId: string,
  game: PuzzlePacks,
  day: number
): PuzzlePackDaily | null {
  const choice = puzzlePackDailyChoice(content, gameId, game, day);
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

export function puzzlePackDailyResumes(
  daily: PuzzlePackDaily,
  content: PuzzlePacksLibrary,
  play: AttemptLibrary,
  game: PuzzlePacks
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
