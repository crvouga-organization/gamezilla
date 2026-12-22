import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ContentAttempt } from './attempt-types';

export const ATTEMPT_IDLE_LIMIT_MS = 300_000;

export function attemptActiveMs(
  attempt: Pick<ContentAttempt, 'active_ms' | 'updated_at'>,
  nowMs: number
): number | null {
  if (attempt.active_ms === undefined || attempt.active_ms === null)
    return null;
  assert.nonNegativeInteger(
    attempt.active_ms,
    'time spent on an attempt is a whole number of milliseconds'
  );
  const since = Math.trunc(nowMs - new Date(attempt.updated_at).getTime());
  if (!Number.isFinite(since)) return attempt.active_ms;
  return (
    attempt.active_ms + Math.min(Math.max(since, 0), ATTEMPT_IDLE_LIMIT_MS)
  );
}
