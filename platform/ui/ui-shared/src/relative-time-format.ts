import { assert } from '@platform/assert-shared/singleton';

export type RelativeTimeParts =
  | { readonly kind: 'justNow' }
  | { readonly kind: 'minutes'; readonly value: number }
  | { readonly kind: 'hours'; readonly value: number }
  | { readonly kind: 'days'; readonly value: number }
  | { readonly kind: 'raw'; readonly value: string };

export const RELATIVE_TIME_TICK_MS = 30_000;

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

export function relativeTimeParts(
  at: string,
  nowMs: number
): RelativeTimeParts {
  return readRelativeTime(at, nowMs).parts;
}

export function readRelativeTime(
  at: string,
  nowMs: number
): { readonly parts: RelativeTimeParts; readonly refreshAt: number | null } {
  const then = Date.parse(at);
  if (!Number.isFinite(then)) {
    const trimmed = at.trim();
    return {
      parts:
        trimmed.length > 0
          ? { kind: 'raw', value: trimmed }
          : { kind: 'justNow' },
      refreshAt: null,
    };
  }
  const elapsed = nowMs - then;
  const kind =
    elapsed < UNIT_MS.hours
      ? 'minutes'
      : elapsed < UNIT_MS.days
        ? 'hours'
        : 'days';
  const unit = UNIT_MS[kind];
  assert.positive(unit, 'Relative time units must be positive');
  const value = Math.max(0, Math.floor(elapsed / unit));
  const delay = Math.min(UNIT_MS.days, (value + 1) * unit - elapsed);
  const ticks = Math.ceil(delay / RELATIVE_TIME_TICK_MS);
  return {
    parts: value === 0 ? { kind: 'justNow' } : { kind, value },
    refreshAt: nowMs + ticks * RELATIVE_TIME_TICK_MS,
  };
}
