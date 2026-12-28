import { parseRateLimitRetryMs } from '@platform/sync-engine-wire-client/sync-http-rate-limit-error';

const ERROR_DELAY_MS = 2_000;
const MAX_ERROR_DELAY_MS = 10_000;

export function uploadRetryMs(
  error: unknown,
  attempts: number,
  random: () => number
): number {
  const rateMs = parseRateLimitRetryMs(error);
  if (rateMs !== null) return rateMs;
  const base = ERROR_DELAY_MS * 2 ** Math.min(attempts, 5);
  const capped = Math.min(MAX_ERROR_DELAY_MS, base);
  const jitter = random() * capped * 0.2;
  return Math.floor(capped + jitter);
}
