import {
  type AttemptLibrary,
  chooseAttemptOpening,
} from '@libs/game-puzzle-shared-ts/attempt-library';
import { BUNDLED_OWNER_ID } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { decodePackDefinition } from '@libs/game-puzzle-shared-ts/content-pack';
import type { ContentRevision } from '@libs/game-puzzle-shared-ts/content-types';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { shippedPacks } from './content-packs';

export const DAY_MS = 86_400_000;

export type DailyPuzzle = {
  readonly pack: ContentRevision;
  readonly puzzle: ContentRevision;
};

export function shippedPackItems(content: ContentLibrary, gameId: string) {
  return shippedPacks(content, gameId).flatMap((pack) => {
    if (pack.owner_id !== BUNDLED_OWNER_ID || pack.game_id !== gameId)
      return [];
    const items = decodePackDefinition(pack.definition)?.items ?? [];
    return items.map((item) => ({ pack, item }));
  });
}

export function dailyPackPuzzle(
  content: ContentLibrary,
  gameId: string,
  game: PuzzleContent,
  now: number
): DailyPuzzle | null {
  const choices = shippedPackItems(content, gameId);
  const choice = choices[Math.floor(now / DAY_MS) % choices.length];
  if (!choice) return null;
  const { pack, item } = choice;
  const puzzle = content.revisions.find((row) => row.id === item.revisionId);
  return matchesPackItem(choice, puzzle, game) &&
    game.rules.validateDefinition(puzzle.definition).valid
    ? { pack, puzzle }
    : null;
}

export function matchesPackItem(
  choice: ReturnType<typeof shippedPackItems>[number],
  puzzle: ContentRevision | undefined,
  game: PuzzleContent
): puzzle is ContentRevision {
  const { pack, item } = choice;
  return (
    puzzle !== undefined &&
    puzzle.kind === 'puzzle' &&
    puzzle.document_id === item.puzzleId &&
    puzzle.game_id === pack.game_id &&
    puzzle.owner_id === BUNDLED_OWNER_ID &&
    puzzle.deleted_at === null &&
    puzzle.rules_version === game.rulesVersion
  );
}

export function dailyPackProgress(
  daily: DailyPuzzle,
  content: ContentLibrary,
  play: AttemptLibrary,
  game: PuzzleContent
) {
  const revisionId = daily.puzzle.id;
  const opening = chooseAttemptOpening({
    content,
    play,
    game,
    revisionId,
    packRevisionId: daily.pack.id,
  });
  const resume = opening.kind === 'resume';
  const credited = play.completions.some(
    (row) => row.puzzle_revision_id === revisionId && row.deleted_at === null
  );
  const solvedBoard =
    !resume &&
    play.attempts.some(
      (row) =>
        row.source_id === revisionId &&
        row.mode === 'ordinary' &&
        row.deleted_at === null
    );
  return { resume, solved: credited || solvedBoard };
}
