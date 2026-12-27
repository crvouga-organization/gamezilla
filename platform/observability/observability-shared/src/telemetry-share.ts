import { assert } from '@platform/assert-shared/singleton';

export const TELEMETRY_SHARE_HEADER = 'x-telemetry-share';
export const PAGE_REPORTS_PER_MINUTE = 120;
export const MIN_TELEMETRY_SHARE = 0.001;

const WINDOW_MS = 10 * 60_000;

export function parseTelemetryShare(value: unknown): number | undefined {
  const share = typeof value === 'string' ? Number(value) : value;
  return typeof share === 'number' && share > 0 && share <= 1
    ? share
    : undefined;
}

export function createTelemetryShareMeter(now: () => number) {
  let windowStartedAt = now();
  let reports = 0;
  let share = 1;
  return {
    report(): number {
      const elapsedMs = now() - windowStartedAt;
      if (elapsedMs >= WINDOW_MS) {
        const budget = (PAGE_REPORTS_PER_MINUTE * elapsedMs) / 60_000;
        share = Math.min(
          1,
          Math.max(MIN_TELEMETRY_SHARE, (share * budget) / Math.max(1, reports))
        );
        windowStartedAt = now();
        reports = 0;
      }
      reports += 1;
      assert.inRange(share, MIN_TELEMETRY_SHARE, 1, 'telemetry share');
      return share;
    },
  };
}
