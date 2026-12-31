import { expect, test } from 'bun:test';
import {
  HOURLY_COST_LIMITS,
  type HourlyUsage,
  judgeHourlyCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import { hourlyCostReport, runHourlyCostAlert } from './hourly-cost-alert';

const WINDOW = {
  from: '2026-12-21T05:00:00Z',
  to: '2026-12-21T06:00:00Z',
};
const NOW_MS = Date.UTC(2026, 11, 21, 6, 10, 0);

const QUIET_HOUR: HourlyUsage = {
  workerRequests: 2_800,
  workerCpuMs: 52_000,
  objectRequests: 3_200,
  objectGbSeconds: 190,
  objectRowsRead: 1_500,
  objectRowsWritten: 1_800,
  busiestObjectAwakeShare: 0.05,
  databaseBusiestMinuteMs: 45_000,
  r2ClassAOps: 1_250,
  r2ClassBOps: 8_000,
};

const SPIKE_HOUR: HourlyUsage = {
  ...QUIET_HOUR,
  workerRequests: HOURLY_COST_LIMITS.workerRequests + 1,
};

const BASE_ENV = {
  CLOUDFLARE_ACCOUNT_ID: 'account-secret-id',
  CLOUDFLARE_ANALYTICS_TOKEN: 'cf-secret-token',
  HYPERDRIVE_ID: 'hd-secret-id',
};

function cfResponse(accounts: readonly unknown[], status = 200) {
  const answers = [...accounts];
  return async () =>
    Response.json(
      { data: { viewer: { accounts: [answers.shift()] } }, errors: null },
      { status }
    );
}

function spikeAnswers(workerRequests = HOURLY_COST_LIMITS.workerRequests + 1) {
  return [
    {
      objects: [{ sum: { requests: 3_200 }, dimensions: { namespaceId: 'h' } }],
    },
    {
      worker: [{ sum: { requests: workerRequests, cpuTimeUs: 52_000_000 } }],
      database: [{ sum: { queryLatency: 45_000 } }],
      r2: [
        { sum: { requests: 1_250 }, dimensions: { actionType: 'PutObject' } },
        { sum: { requests: 8_000 }, dimensions: { actionType: 'GetObject' } },
      ],
    },
    {
      duration: [
        { sum: { duration: 190, rowsRead: 1_500, rowsWritten: 1_800 } },
      ],
      busiest: [{ sum: { activeTime: 180_000_000 } }],
    },
  ];
}

test('hourlyCostReport formats a concise table without secrets', () => {
  const ok = hourlyCostReport(judgeHourlyCost(QUIET_HOUR), WINDOW);
  expect(ok).toContain('within budget');
  expect(ok).toContain('2026-12-21T05:00:00Z');
  expect(ok).toContain('| Check | Measured | Limit | Result |');
  const breached = hourlyCostReport(judgeHourlyCost(SPIKE_HOUR), WINDOW);
  expect(breached).toContain('SPIKE DETECTED');
  expect(breached).toContain('FAIL');
});

test('hourly cost reports spikes and unavailable measurements without issue credentials', async () => {
  for (const [requests, status, expected] of [
    [1000, 200, 0],
    [HOURLY_COST_LIMITS.workerRequests + 1, 200, 1],
    [1000, 500, 1],
  ] as const) {
    const output: string[] = [];
    expect(
      await runHourlyCostAlert({
        fetch: cfResponse(spikeAnswers(requests), status),
        nowMs: () => NOW_MS,
        env: BASE_ENV,
        write: (text) => output.push(text),
      })
    ).toBe(expected);
    expect(output.join('')).not.toContain(BASE_ENV.CLOUDFLARE_ANALYTICS_TOKEN);
  }
});
