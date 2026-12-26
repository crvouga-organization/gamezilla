import { UTC_DAY_MS } from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { projectAttemptPosition } from '@product/game-puzzle-shared/attempt-library';
import type {
  AttemptPosition,
  ContentAttempt,
  ContentCompletion,
} from '@product/game-puzzle-shared/attempt-types';
import type { PackIndex } from '@product/game-puzzle-shared/puzzle-pack-progress';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import {
  type PuzzleStars,
  savedStars,
} from '@product/game-puzzle-shared/puzzle-stars';
import type { PuzzlePackDaily } from './puzzle-pack-daily';
import {
  matchesPackItem,
  shippedPackItems,
  shippedPacks,
} from './puzzle-packs';

type PracticeSource = {
  readonly gameId: string;
  readonly game: PuzzlePacks;
  readonly content: PuzzlePacksLibrary;
  readonly index: PackIndex;
  readonly day: number;
  readonly dailyId: string | undefined;
};

type PackPick = Pick<PuzzlePackDaily, 'pack' | 'puzzle'>;
type Candidate = PackPick & {
  readonly stars: PuzzleStars;
  readonly resume: boolean;
  readonly daysSince: number | null;
};

function daysSincePlay(day: number, updatedAt: string) {
  const playedDay = Math.floor(Date.parse(updatedAt) / UTC_DAY_MS);
  return Number.isFinite(playedDay) ? day - playedDay : null;
}

function replayStatus(
  source: PracticeSource,
  pick: PackPick & { credit: ContentCompletion },
  attempt: ContentAttempt,
  position: AttemptPosition | undefined
) {
  if (
    attempt.puzzle_id !== pick.puzzle.document_id ||
    position?.owner_id !== attempt.owner_id ||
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

function scoredPuzzles({ content, gameId, game, index }: PracticeSource) {
  const seen = new Set<string>();
  const puzzles = [];
  for (const choice of shippedPackItems(shippedPacks(content, gameId))) {
    const id = choice.item.revisionId;
    if (!id || seen.has(id)) continue;
    const credit = index.completed.get(id);
    const puzzle = index.revisions.get(id);
    if (
      !credit ||
      credit.puzzle_id !== choice.item.puzzleId ||
      !matchesPackItem(choice, puzzle, game)
    )
      continue;
    const stars = savedStars(credit.statistics);
    if (!stars) continue;
    seen.add(id);
    puzzles.push({ pack: choice.pack, puzzle, stars, credit });
  }
  return puzzles;
}

export function packPractice(source: PracticeSource) {
  const { completed, byPack, positions } = source.index;
  if (!completed.size) return null;
  const puzzles = scoredPuzzles(source);
  const choices: Candidate[] = [];
  for (const pick of puzzles) {
    if (pick.puzzle.id === source.dailyId) continue;
    const attempt = byPack.get(pick.pack.id)?.get(pick.puzzle.id);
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
