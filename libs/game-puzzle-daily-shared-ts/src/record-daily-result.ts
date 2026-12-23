import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  type DailyPuzzles,
  lastDailyDayOf,
  utcDayOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import type { DailyResultRow } from './daily-results';

export type FinishedDailyTry = {
  readonly ownerId: string;
  readonly gameId: string;
  readonly puzzleId: string;
  readonly solved: boolean;
  readonly moves: DailyResultRow['moves'];
  readonly durationMs: DailyResultRow['duration_ms'];
  readonly hints: number;
  readonly stars: DailyResultRow['stars'];
  readonly startedAt: DailyResultRow['started_at'];
};

export async function recordDailyResult(
  ctx: MutationCtx,
  daily: DailyPuzzles | undefined,
  tried: FinishedDailyTry
): Promise<void> {
  if (daily === undefined) return;
  assert.nonEmptyString(tried.ownerId, 'a daily result belongs to someone');
  const now = ctx.env.now();
  const day = lastDailyDayOf(daily, tried.puzzleId, utcDayOf(now.getTime()));
  if (day === null) return;
  const finishedAt = now.toISOString();
  await ctx.tx.run(sql`
    INSERT INTO puzzle_content_daily_results
      (id, owner_id, game_id, day, puzzle_id, outcome, moves, duration_ms, hints, stars, started_at, finished_at, solved_at)
    VALUES (${`${tried.ownerId}:${tried.gameId}:${day}`}, ${tried.ownerId}, ${tried.gameId}, ${day},
      ${tried.puzzleId}, ${tried.solved ? 'solved' : 'missed'}, ${tried.moves}, ${tried.durationMs},
      ${tried.hints}, ${tried.stars}, ${tried.startedAt}, ${finishedAt}, ${tried.solved ? finishedAt : null})
    ON CONFLICT (owner_id, day, game_id) DO UPDATE SET
      outcome = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.outcome ELSE puzzle_content_daily_results.outcome END,
      moves = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.moves ELSE puzzle_content_daily_results.moves END,
      duration_ms = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.duration_ms ELSE puzzle_content_daily_results.duration_ms END,
      hints = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.hints ELSE puzzle_content_daily_results.hints END,
      stars = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.stars ELSE puzzle_content_daily_results.stars END,
      started_at = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.started_at ELSE puzzle_content_daily_results.started_at END,
      finished_at = CASE WHEN excluded.finished_at < puzzle_content_daily_results.finished_at THEN excluded.finished_at ELSE puzzle_content_daily_results.finished_at END,
      solved_at = CASE WHEN puzzle_content_daily_results.solved_at IS NULL OR excluded.solved_at < puzzle_content_daily_results.solved_at THEN excluded.solved_at ELSE puzzle_content_daily_results.solved_at END
    WHERE excluded.finished_at < puzzle_content_daily_results.finished_at
      OR (excluded.solved_at IS NOT NULL AND puzzle_content_daily_results.solved_at IS NULL)
      OR excluded.solved_at < puzzle_content_daily_results.solved_at
  `);
}
