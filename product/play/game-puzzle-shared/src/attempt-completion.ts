import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type {
  PuzzleMoveTarget,
  PuzzlePacks,
} from '@platform/turn-game-shared/game-puzzle-packs';
import { recordDailyResult } from '@product/game-puzzle-daily-shared/record-daily-result';
import type { ContentAttempt } from './attempt-types';
import { bundledPuzzleId } from './bundled-content';
import { solveStars } from './puzzle-stars';

type FinishedAttempt = {
  readonly attempt: ContentAttempt;
  readonly positionId: string;
  readonly game: PuzzlePacks;
  readonly definition: string;
  readonly state: string;
  readonly hintsUsed: number;
  readonly activeMs: number | null;
};

type SolvedScore = {
  readonly stars: number;
  readonly moves: number | null;
  readonly statistics: string;
};

function countedMoves(
  moveTarget: PuzzleMoveTarget | null,
  statistics: ReturnType<NonNullable<PuzzlePacks['statistics']>> | undefined
): number | null {
  const moves = moveTarget?.moves ?? statistics?.['moves'];
  return typeof moves === 'number' && Number.isSafeInteger(moves)
    ? moves
    : null;
}

function solvedScore(args: FinishedAttempt): SolvedScore {
  const moveTarget =
    args.game.moveTarget?.(args.definition, args.state) ?? null;
  const statistics = args.game.statistics?.(args.definition, args.state);
  const stars = solveStars(args.hintsUsed, false, moveTarget);
  return {
    stars,
    moves: countedMoves(moveTarget, statistics),
    statistics: JSON.stringify({ ...statistics, stars }),
  };
}

async function writeCompletion(
  ctx: MutationCtx,
  args: FinishedAttempt,
  score: SolvedScore
): Promise<void> {
  const { attempt } = args;
  const better = sql`COALESCE(CAST(json_extract(puzzle_content_completions.statistics, '$.stars') AS INTEGER), 0) < ${score.stars}`;
  const fewer = sql`(excluded.best_moves IS NOT NULL AND (puzzle_content_completions.best_moves IS NULL OR excluded.best_moves < puzzle_content_completions.best_moves))`;
  const quicker = sql`(excluded.best_duration_ms IS NOT NULL AND (puzzle_content_completions.best_duration_ms IS NULL OR excluded.best_duration_ms < puzzle_content_completions.best_duration_ms))`;
  await ctx.tx.run(sql`
    INSERT INTO puzzle_content_completions
      (id, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics, best_moves, best_duration_ms)
    VALUES (${`${attempt.owner_id}:${attempt.source_id}`}, ${attempt.owner_id}, ${attempt.puzzle_id},
      ${attempt.source_id}, ${attempt.id}, ${args.positionId}, ${score.statistics}, ${score.moves}, ${args.activeMs})
    ON CONFLICT (owner_id, puzzle_revision_id) DO UPDATE SET
      attempt_id = CASE WHEN ${better} THEN excluded.attempt_id ELSE puzzle_content_completions.attempt_id END,
      position_id = CASE WHEN ${better} THEN excluded.position_id ELSE puzzle_content_completions.position_id END,
      statistics = CASE WHEN ${better} THEN excluded.statistics ELSE puzzle_content_completions.statistics END,
      best_moves = CASE WHEN ${fewer} THEN excluded.best_moves ELSE puzzle_content_completions.best_moves END,
      best_duration_ms = CASE WHEN ${quicker} THEN excluded.best_duration_ms ELSE puzzle_content_completions.best_duration_ms END
    WHERE ${better} OR ${fewer} OR ${quicker}
  `);
}

export async function recordAttemptCompletion(
  ctx: MutationCtx,
  args: FinishedAttempt
): Promise<void> {
  const { attempt } = args;
  if (
    attempt.mode !== 'ordinary' ||
    !args.game.rules.complete(args.definition, args.state)
  )
    return;
  ctx.env.shareSoon?.();
  const score = solvedScore(args);
  const puzzleId = bundledPuzzleId(attempt.game_id, attempt.puzzle_id);
  await Promise.all([
    writeCompletion(ctx, args, score),
    puzzleId === null
      ? undefined
      : recordDailyResult(ctx, args.game.daily, {
          ownerId: attempt.owner_id,
          gameId: attempt.game_id,
          puzzleId,
          solved: true,
          moves: score.moves,
          durationMs: args.activeMs,
          hints: args.hintsUsed,
          stars: score.stars,
          startedAt: attempt.created_at ?? null,
        }),
  ]);
}
