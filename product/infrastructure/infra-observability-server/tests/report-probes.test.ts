import { expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { reportsHeard } from '@product/infra-observability-server/report-probes';
import { counter, DAY, HOUR } from './metric-fixtures';

const NOW = Date.UTC(2026, 11, 20);

const devices = (environment: string, platform: string, fromMs: number) =>
  counter({
    name: 'app.experience.target',
    environment,
    attributes: {
      'app.experience.target': 'cold-launch-fast',
      'app.outcome': 'good',
      'app.platform': platform,
    },
    perSecond: 0.01,
    range: { fromMs, toMs: fromMs + HOUR, stepMs: 10 * 60_000 },
  });

test('counts the series a source reported in one environment over a day', async () => {
  const source = staticMetricSource([
    ...devices('prd', 'ios', NOW - 3 * HOUR),
    ...devices('prd', 'android', NOW - 5 * HOUR),
    ...devices('prd', 'desktop', NOW - 2 * DAY),
    ...devices('dev', 'ios', NOW - HOUR),
  ]);
  expect(
    await reportsHeard({
      source,
      reports: 'devices',
      environment: 'prd',
      atMs: NOW,
    })
  ).toBe(2);
  expect(
    await reportsHeard({
      source,
      reports: 'background',
      environment: 'prd',
      atMs: NOW,
    })
  ).toBe(0);
});
