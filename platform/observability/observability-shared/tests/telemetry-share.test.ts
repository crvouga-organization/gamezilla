import { expect, test } from 'bun:test';
import {
  createTelemetryShareMeter,
  MIN_TELEMETRY_SHARE,
  PAGE_REPORTS_PER_MINUTE,
  parseTelemetryShare,
} from '@platform/observability-shared/telemetry-share';

const MINUTE_MS = 60_000;

function reportsPerMinute(pagesPerMinute: number, windows: number): number {
  let now = 0;
  let share = 1;
  let sent = 0;
  const meter = createTelemetryShareMeter(() => now);
  for (let window = 0; window < windows; window++) {
    sent = Math.max(1, Math.round(pagesPerMinute * 10 * share));
    for (let report = 0; report < sent; report++) meter.report();
    now += 10 * MINUTE_MS;
    share = meter.report();
  }
  return sent / 10;
}

test('every page reports while there are few', () => {
  expect(reportsPerMinute(PAGE_REPORTS_PER_MINUTE / 2, 4)).toBe(
    PAGE_REPORTS_PER_MINUTE / 2
  );
});

test('fifty times the pages do not mean more reports', () => {
  expect(reportsPerMinute(PAGE_REPORTS_PER_MINUTE * 50, 4)).toBeLessThan(
    PAGE_REPORTS_PER_MINUTE * 1.1
  );
});

test('only a share above zero and up to one is believed', () => {
  expect(parseTelemetryShare('0.25')).toBe(0.25);
  expect(parseTelemetryShare(MIN_TELEMETRY_SHARE)).toBe(MIN_TELEMETRY_SHARE);
  for (const bad of ['0', '-1', '2', '', 'many', null, undefined, Number.NaN])
    expect(parseTelemetryShare(bad)).toBeUndefined();
});
