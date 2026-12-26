import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';

type Review = {
  readonly due: number;
  readonly last: number;
  readonly streak: number;
  readonly misses: number;
};
export type Practice = Partial<Record<GameSide, Review>>;

const intervals = [1, 3, 7, 14];
const day = 86_400_000;

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function increment(value: number) {
  return Math.min(value + 1, Number.MAX_SAFE_INTEGER);
}

export function timestamp(value: unknown): value is number {
  return count(value) && Number.isFinite(new Date(value).getTime());
}

function fields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function review(value: unknown): Review | undefined {
  if (!fields(value)) return;
  const { due, last, streak, misses } = value;
  return timestamp(due) &&
    timestamp(last) &&
    due >= last &&
    count(streak) &&
    count(misses)
    ? { due, last, streak, misses }
    : undefined;
}

export function readPractice(value: unknown): Practice | undefined {
  if (!fields(value)) return;
  const practice: Practice = {};
  for (const side of GAME_SIDES) {
    const saved = review(value[side]);
    if (saved) practice[side] = saved;
  }
  return Object.keys(practice).length ? practice : undefined;
}

function validAttempt(prior: Review | undefined, last: number) {
  return timestamp(last) && last >= (prior?.last ?? 0);
}

export function nextReview(
  prior: Review | undefined,
  kind: 'clean' | 'help',
  now: number
): Review | undefined {
  const last = Math.floor(now);
  if (!validAttempt(prior, last)) return;
  const misses = prior?.misses ?? 0;
  if (kind === 'help')
    return { due: last, last, streak: 0, misses: increment(misses) };
  if (prior && last < prior.due) return;
  const streak = prior?.streak ?? 0;
  const due = last + (intervals[streak] ?? 30) * day;
  if (!timestamp(due)) return;
  return { due, last, streak: increment(streak), misses };
}
