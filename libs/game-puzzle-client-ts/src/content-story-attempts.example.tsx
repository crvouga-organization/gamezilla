import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import type {
  AttemptPosition,
  ContentAttempt,
  ContentCompletion,
} from '@libs/game-puzzle-shared-ts/attempt-types';
import type { ContentRevision } from '@libs/game-puzzle-shared-ts/content-types';
import { COUNTING } from './content-story-counting.example';
import { DAY_MS, STORY_ME, STORY_NOW } from './content-story-engine.example';

type PlayedPuzzle = {
  readonly source: Pick<ContentRevision, 'id' | 'document_id'>;
  readonly pack?: string | undefined;
  readonly counts: readonly number[];
  readonly daysAgo?: number | undefined;
  readonly mode?: ContentAttempt['mode'];
  readonly stars?: number | undefined;
};

export const attemptIdOf = (source: { readonly id: string }): string =>
  `attempt-${source.id}`;

function countedHistory(counts: readonly number[]): string {
  return JSON.stringify({
    entries: counts.map((count, index) => ({
      action: index === 0 ? null : String(count - (counts[index - 1] ?? count)),
      state: String(count),
    })),
    cursor: counts.length - 1,
  });
}

export function savedPosition(
  attemptId: string,
  id: string,
  counts: readonly number[]
): AttemptPosition {
  return {
    id,
    owner_id: STORY_ME,
    attempt_id: attemptId,
    parent_id: null,
    history: countedHistory(counts),
    conflicted: false,
    deleted_at: null,
  };
}

function savedCredit(
  source: PlayedPuzzle['source'],
  positionId: string,
  stars: number
): ContentCompletion {
  return {
    id: `credit-${source.id}`,
    owner_id: STORY_ME,
    puzzle_id: source.document_id,
    puzzle_revision_id: source.id,
    attempt_id: attemptIdOf(source),
    position_id: positionId,
    statistics: JSON.stringify({ stars }),
    deleted_at: null,
  };
}

export function playedPuzzles(
  puzzles: readonly PlayedPuzzle[]
): AttemptLibrary {
  const saved = puzzles.map((puzzle, index) => {
    const id = attemptIdOf(puzzle.source);
    const position = savedPosition(id, `${id}-now`, puzzle.counts);
    const attempt: ContentAttempt = {
      id,
      owner_id: STORY_ME,
      puzzle_id: puzzle.source.document_id,
      source_id: puzzle.source.id,
      game_id: COUNTING,
      mode: puzzle.mode ?? 'ordinary',
      pack_revision_id: puzzle.pack ?? null,
      current_position_id: position.id,
      activity_order: puzzles.length - index,
      rules_version: 1,
      deleted_at: null,
      updated_at: new Date(
        STORY_NOW - (puzzle.daysAgo ?? 0) * DAY_MS
      ).toISOString(),
    };
    const credit =
      puzzle.stars === undefined
        ? []
        : [savedCredit(puzzle.source, position.id, puzzle.stars)];
    return { attempt, position, credit };
  });
  return {
    attempts: saved.map((row) => row.attempt),
    positions: saved.map((row) => row.position),
    completions: saved.flatMap((row) => row.credit),
  };
}
