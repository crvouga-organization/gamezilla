import { plural, t } from '@lingui/core/macro';
import type {
  DailyScore,
  DailyStanding,
  DailyStreak,
} from '@product/game-puzzle-daily-shared/daily-results';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';

const STARS = 3;

export function daysInARow(days: number): string {
  return plural(days, { one: '# day in a row', other: '# days in a row' });
}

export function dayRun(days: number): string {
  return t`${days}-day run`;
}

function movesText(moves: number): string {
  return plural(moves, { one: '# move', other: '# moves' });
}

function scoreParts(score: DailyScore): readonly string[] {
  return [
    ...(score.moves === null ? [] : [movesText(score.moves)]),
    ...(score.durationMs === null ? [] : [formatPuzzleClock(score.durationMs)]),
  ];
}

export function dailyScoreText(score: DailyScore | null): string {
  if (score === null) return t`Not played yet`;
  if (!score.solved)
    return score.solvedLater ? t`Solved on another try` : t`Not solved yet`;
  const stars =
    score.stars === null
      ? t`Solved`
      : plural(score.stars, { one: '# star', other: '# stars' });
  return [stars, ...scoreParts(score)].join(' · ');
}

export function dailyStreakText(streak: DailyStreak): string {
  if (streak.current === 0) return t`Solve today's puzzle to start a run.`;
  const run = daysInARow(streak.current);
  if (!streak.today) return t`${run}. Solve today's puzzle to add one.`;
  return streak.best > streak.current
    ? t`${run}. Your best is ${streak.best}.`
    : t`${run}. That's your best yet.`;
}

function starRow(score: DailyScore): string {
  if (score.stars === null) return t`Solved`;
  return '★'.repeat(score.stars) + '☆'.repeat(STARS - score.stars);
}

export function dailyShareText(title: string, standing: DailyStanding): string {
  const { score, game } = standing;
  const result =
    score === null
      ? []
      : score.solved
        ? [[starRow(score), ...scoreParts(score)].join(' · ')]
        : [score.solvedLater ? t`Solved on another try` : t`Not solved yet`];
  return [
    t`${title} daily puzzle No. ${standing.number}`,
    ...result,
    ...(game.current > 1 ? [daysInARow(game.current)] : []),
  ].join('\n');
}
