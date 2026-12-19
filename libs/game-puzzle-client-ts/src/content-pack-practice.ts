import {
  type AttemptLibrary,
  projectAttemptPosition,
} from '@libs/game-puzzle-shared-ts/attempt-library';
import type {
  AttemptPosition,
  ContentAttempt,
  ContentCompletion,
} from '@libs/game-puzzle-shared-ts/attempt-types';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import {
  type PuzzleStars,
  savedStars,
} from '@libs/game-puzzle-shared-ts/puzzle-stars';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import {
  DAY_MS,
  type DailyPuzzle,
  matchesPackItem,
  shippedPackItems,
} from './content-daily-puzzle';
import { currentAttempt } from './content-packs';

type PracticeSource = {
  readonly owner: string;
  readonly gameId: string;
  readonly game: PuzzleContent;
  readonly content: ContentLibrary;
  readonly play: AttemptLibrary;
  readonly day: number;
  readonly dailyId: string | undefined;
};

type Candidate = DailyPuzzle & {
  readonly stars: PuzzleStars;
  readonly resume: boolean;
  readonly daysSince: number | null;
};

function practiceHistory({ owner, gameId, game, play }: PracticeSource) {
  const scores = new Map<string, ContentCompletion>();
  for (const row of play.completions) {
    if (row.owner_id === owner && row.deleted_at === null)
      scores.set(row.puzzle_revision_id, row);
  }
  const latest = new Map<string, ContentAttempt>();
  for (const row of play.attempts) {
    if (
      row.game_id === gameId &&
      currentAttempt(row, owner, game) &&
      !latest.has(row.source_id)
    )
      latest.set(row.source_id, row);
  }
  const positions = new Map(play.positions.map((row) => [row.id, row]));
  return { scores, latest, positions };
}

function daysSincePlay(day: number, updatedAt: string) {
  const playedDay = Math.floor(Date.parse(updatedAt) / DAY_MS);
  return Number.isFinite(playedDay) ? day - playedDay : null;
}

function replayStatus(
  source: PracticeSource,
  pick: DailyPuzzle & { credit: ContentCompletion },
  attempt: ContentAttempt,
  position: AttemptPosition | undefined
) {
  if (
    attempt.puzzle_id !== pick.puzzle.document_id ||
    attempt.pack_revision_id !== pick.pack.id ||
    position?.owner_id !== source.owner ||
    position.attempt_id !== attempt.id ||
    position.deleted_at !== null
  )
    return null;
  const daysSince = daysSincePlay(source.day, attempt.updated_at);
  if (
    attempt.id === pick.credit.attempt_id &&
    position.id === pick.credit.position_id
  )
    return { resume: false, daysSince };
  if (!source.game.rules.validateDefinition(pick.puzzle.definition).valid)
    return null;
  const board = projectAttemptPosition({
    position,
    game: source.game,
    definition: pick.puzzle.definition,
  });
  return board ? { resume: !board.complete, daysSince } : null;
}

const REVIEW_DAYS = { 1: 1, 2: 3, 3: 7 } as const;

function priority(pick: Candidate) {
  if (pick.resume) return 0;
  if (pick.daysSince !== null && pick.daysSince >= REVIEW_DAYS[pick.stars])
    return 1;
  return pick.stars < 3 ? 2 : 3;
}

function byPriority(a: Candidate, b: Candidate) {
  return (
    priority(a) - priority(b) ||
    a.stars - b.stars ||
    (b.daysSince ?? 0) - (a.daysSince ?? 0)
  );
}

function scoredPuzzles(
  { content, gameId, game }: PracticeSource,
  scores: Map<string, ContentCompletion>
) {
  const editions = new Map(content.revisions.map((row) => [row.id, row]));
  const puzzles = [];
  for (const choice of shippedPackItems(content, gameId)) {
    const id = choice.item.revisionId;
    if (!id) continue;
    const credit = scores.get(id);
    const puzzle = editions.get(id);
    if (
      !credit ||
      credit.puzzle_id !== choice.item.puzzleId ||
      !matchesPackItem(choice, puzzle, game)
    )
      continue;
    const stars = savedStars(credit.statistics);
    if (!stars) continue;
    scores.delete(id);
    puzzles.push({ pack: choice.pack, puzzle, stars, credit });
  }
  return puzzles;
}

export function packPractice(source: PracticeSource) {
  const { scores, latest, positions } = practiceHistory(source);
  if (!scores.size) return null;
  const puzzles = scoredPuzzles(source, scores);
  const choices: Candidate[] = [];
  for (const pick of puzzles) {
    if (pick.puzzle.id === source.dailyId) continue;
    const attempt = latest.get(pick.puzzle.id);
    // Credit can arrive before pack progress, and may refer to an older solve.
    if (!attempt) continue;
    const status = replayStatus(
      source,
      pick,
      attempt,
      positions.get(attempt.current_position_id)
    );
    if (status) choices.push({ ...pick, ...status });
  }
  const next = choices
    .sort(byPriority)
    .find(
      (pick) =>
        priority(pick) < 3 &&
        source.game.rules.validateDefinition(pick.puzzle.definition).valid
    );
  if (!next) return null;
  const earned = puzzles.reduce((sum, pick) => sum + pick.stars, 0);
  return { next, earned, total: puzzles.length * 3 };
}
