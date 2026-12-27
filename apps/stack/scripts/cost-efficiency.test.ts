import { expect, test } from 'bun:test';
import { PLACED_ROUND_STATUS } from '@apps/api/placed-schedule';
import { MEASURED_PRODUCTION_WEEK } from '@product/infra-cost-shared/infra-cost-assumptions';
import { judgeMeasuredCost } from '@product/infra-cost-shared/infra-cost-usage';
import {
  lastCompleteDays,
  r2OperationClass,
  readCloudflareUsage,
} from './cloudflare-usage';
import { costReport, projectionReport } from './cost-efficiency';

const window = lastCompleteDays(Date.UTC(2026, 11, 21, 6, 41));
const days = [14, 15, 16, 17, 18, 19, 20].map((day) => `2026-12-${day}`);

function read(accounts: readonly unknown[], status = 200) {
  const sent: string[] = [];
  const answers = [...accounts];
  const usage = readCloudflareUsage({
    accountId: 'account',
    token: 'token',
    script: 'app-production',
    bucket: 'app-production',
    database: 'database',
    window,
    fetch: async (_url, init) => {
      sent.push(String(init?.body));
      return Response.json(answers.shift(), { status });
    },
  });
  return { usage, sent };
}

const account = (value: unknown) => ({
  data: { viewer: { accounts: [value] } },
  errors: null,
});

test('the window is the seven complete days before today', () => {
  expect(window).toEqual({ from: '2026-12-14', to: '2026-12-20' });
});

test('storage operations are priced by their billing class', () => {
  expect(r2OperationClass('PutObject')).toBe('a');
  expect(r2OperationClass('ListObjectsV2')).toBe('a');
  expect(r2OperationClass('HeadObject')).toBe('b');
  expect(r2OperationClass('GetObject')).toBe('b');
  expect(r2OperationClass('DeleteObject')).toBe('free');
  expect(r2OperationClass('AbortMultipartUpload')).toBe('free');
});

const lastDayCpu = {
  playerCpu: [
    {
      sum: { requests: 40_000, cpuTimeUs: 1_000_000_000 },
      quantiles: { cpuTimeP90: 60_000, cpuTimeP99: 180_000 },
    },
  ],
  roundCpu: [],
  cronCpu: [
    {
      sum: { requests: 1_440, cpuTimeUs: 432_000 },
      quantiles: { cpuTimeP90: 400, cpuTimeP99: 700 },
    },
  ],
};

test('the week the hub never slept is reported over budget', async () => {
  const { usage, sent } = read([
    account({
      objects: [
        { sum: { requests: 90_000 }, dimensions: { namespaceId: 'h' } },
      ],
    }),
    account({
      worker: days.map((date) => ({
        sum: { requests: 40_000, cpuTimeUs: 900_000_000 },
        dimensions: { date },
      })),
      ...lastDayCpu,
      duration: [
        { sum: { duration: 40_000, rowsRead: 10, rowsWritten: 200_000 } },
      ],
      busiest: [{ sum: { activeTime: 86_783_867_632 } }],
      database: [{ sum: { queryLatency: 44_601 } }],
      objectStorage: [{ max: { storedBytes: 900 } }],
      r2: [
        { sum: { requests: 70_000 }, dimensions: { actionType: 'PutObject' } },
        { sum: { requests: 9 }, dimensions: { actionType: 'DeleteObject' } },
      ],
      r2Storage: [{ max: { payloadSize: 7, metadataSize: 1 } }],
    }),
  ]);
  const measured = await usage;
  expect(measured).toMatchObject({
    days: 7,
    workerCpuMs: 6_300_000,
    databaseBusiestMinuteMs: 44_601,
    r2ClassAOps: 70_000,
    r2ClassBOps: 0,
    r2StoredBytes: 8,
    cpu: {
      player: { invocations: 40_000, meanMs: 25, p90Ms: 60, p99Ms: 180 },
      round: { invocations: 0 },
      cron: { invocations: 1_440, meanMs: 0.3, p90Ms: 0.4, p99Ms: 0.7 },
    },
  });
  expect(sent[1]).toContain('"namespaces":["h"]');
  expect(sent[1]).toContain('"database":"database"');
  expect(sent[1]).toContain(`httpResponseStatus:${PLACED_ROUND_STATUS}`);
  expect(sent[1]).toContain(`httpResponseStatus_neq:${PLACED_ROUND_STATUS}`);
  const cost = judgeMeasuredCost(measured);
  expect(cost.overageUsd).toBe(0);
  expect(cost.passed).toBe(false);
  expect(costReport(cost)).toContain('OVER BUDGET');
});

test('the daily report projects growth and says which assumptions no longer hold', () => {
  const report = projectionReport(MEASURED_PRODUCTION_WEEK);
  expect(report).toContain('| 1,000,000 | $');
  expect(report).not.toContain('UPDATE THE MODEL');
  expect(
    projectionReport({
      ...MEASURED_PRODUCTION_WEEK,
      objectRequests: MEASURED_PRODUCTION_WEEK.objectRequests * 5,
    })
  ).toContain('UPDATE THE MODEL');
  expect(projectionReport({ ...MEASURED_PRODUCTION_WEEK, days: 0 })).toBe('');
});

test('a refused or unavailable reading never becomes a pass', async () => {
  await expect(
    read([{ data: null, errors: [{ message: 'not authorized' }] }]).usage
  ).rejects.toThrow('not authorized');
  await expect(read([{}], 403).usage).rejects.toThrow('HTTP 403');
  await expect(read([account({})]).usage).rejects.toThrow();
});
