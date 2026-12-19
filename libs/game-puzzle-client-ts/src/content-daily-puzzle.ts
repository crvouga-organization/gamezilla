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

function dailyPackItem(content: ContentLibrary, gameId: string, now: number) {
  const choices = shippedPacks(content, gameId).flatMap((pack) => {
    if (pack.owner_id !== BUNDLED_OWNER_ID || pack.game_id !== gameId)
      return [];
    const items = decodePackDefinition(pack.definition)?.items ?? [];
    return items.map((item) => ({ pack, item }));
  });
  if (choices.length === 0) return null;
  return choices[Math.floor(now / DAY_MS) % choices.length];
}

export function dailyPackPuzzle(
  content: ContentLibrary,
  gameId: string,
  game: PuzzleContent,
  now: number
): DailyPuzzle | null {
  const choice = dailyPackItem(content, gameId, now);
  if (!choice) return null;
  const { pack, item } = choice;
  const puzzle = content.revisions.find((row) => row.id === item.revisionId);
  if (
    !puzzle ||
    puzzle.kind !== 'puzzle' ||
    puzzle.document_id !== item.puzzleId ||
    puzzle.game_id !== gameId ||
    puzzle.owner_id !== BUNDLED_OWNER_ID ||
    puzzle.deleted_at !== null ||
    puzzle.rules_version !== game.rulesVersion ||
    !game.rules.validateDefinition(puzzle.definition).valid
  )
    return null;
  return { pack, puzzle };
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
