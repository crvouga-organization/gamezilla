import { assert } from '@platform/assert-shared/singleton';
import { parseRateLimitRetryMs } from './sync-http-rate-limit-error';

const ERROR_DELAY_MS = 2_000;
const MAX_ERROR_DELAY_MS = 10_000;
const PROLONGED_AFTER_ATTEMPTS = 12;
const MAX_PROLONGED_ERROR_DELAY_MS = 300_000;

export function uploadRetryMs(
  error: unknown,
  attempts: number,
  random: () => number
): number {
  assert.nonNegativeInteger(
    attempts,
    'upload retry attempt count must be non-negative'
  );
  const rateMs = parseRateLimitRetryMs(error);
  if (rateMs !== null) return rateMs;
  if (attempts > PROLONGED_AFTER_ATTEMPTS) {
    const escalated = Math.min(
      MAX_PROLONGED_ERROR_DELAY_MS,
      MAX_ERROR_DELAY_MS * 2 ** Math.min(attempts - PROLONGED_AFTER_ATTEMPTS, 5)
    );
    return Math.floor(escalated * (0.5 + 0.5 * random()));
  }
  const base = ERROR_DELAY_MS * 2 ** Math.min(attempts, 5);
  const capped = Math.min(MAX_ERROR_DELAY_MS, base);
  const jitter = random() * capped * 0.2;
  return Math.floor(capped + jitter);
}
