import { expect, test } from 'bun:test';
import { PLACED_ROUND_STATUS } from '@apps/api/placed-schedule';
import { MEASURED_PRODUCTION_WEEK } from '@product/infra-cost-shared/infra-cost-assumptions';
import {
  judgeHourlyCost,
  judgeMeasuredCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import {
  lastCompleteDays,
  lastCompleteHour,
  namespaceUsageReport,
  r2OperationClass,
  readCloudflareHourlyUsage,
  readCloudflareUsage,
  readCloudflareUsageReport,
} from './cloudflare-usage';
import {
  costReport,
  dailyCostOutput,
  projectionReport,
} from './cost-efficiency';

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
      workerCpuMs: MEASURED_PRODUCTION_WEEK.workerCpuMs * 3,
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

function namespaceUsageAnswers() {
  return [
    account({
      objects: [
        { sum: { requests: 100 }, dimensions: { namespaceId: 'ns-room' } },
        { sum: { requests: 900 }, dimensions: { namespaceId: 'ns-hub' } },
      ],
    }),
    account({
      worker: days.map((date) => ({
        sum: { requests: 1_000, cpuTimeUs: 1_000_000 },
        dimensions: { date },
      })),
      ...lastDayCpu,
      duration: [
        {
          sum: {
            duration: 12.5,
            activeTime: 3_000_000,
            rowsRead: 50,
            rowsWritten: 5,
          },
          dimensions: { namespaceId: 'ns-room' },
        },
        {
          sum: {
            duration: 400.25,
            activeTime: 86_000_000,
            rowsRead: 10,
            rowsWritten: 200,
          },
          dimensions: { namespaceId: 'ns-hub' },
        },
      ],
      busiest: [
        {
          sum: { activeTime: 86_000_000 },
          dimensions: { objectId: 'obj-1', namespaceId: 'ns-hub' },
        },
      ],
      database: [{ sum: { queryLatency: 100 } }],
      objectStorage: [
        { max: { storedBytes: 2_048 }, dimensions: { namespaceId: 'ns-room' } },
        { max: { storedBytes: 512 }, dimensions: { namespaceId: 'ns-hub' } },
      ],
      r2: [],
      r2Storage: [],
    }),
  ];
}

test('per-namespace Durable Object usage breaks down requests, duration, active time, rows, and storage', async () => {
  const sent: string[] = [];
  const answers = namespaceUsageAnswers();
  const report = await readCloudflareUsageReport({
    accountId: 'account',
    token: 'token',
    script: 'app-production',
    bucket: 'app-production',
    database: 'database',
    window,
    fetch: async (_url, init) => {
      sent.push(String(init?.body));
      return Response.json(answers.shift());
    },
  });
  expect(sent[1]).toContain('dimensions{namespaceId}');
  expect(sent[1]).toContain('dimensions{objectId namespaceId}');
  expect(report.busiestNamespaceId).toBe('ns-hub');
  expect(report.namespaces.map((ns) => ns.namespaceId)).toEqual([
    'ns-hub',
    'ns-room',
  ]);
  expect(report.usage.objectRequests).toBe(1_000);
  expect(report.usage.objectGbSeconds).toBe(412.75);
  expect(report.usage.objectStoredBytes).toBe(2_560);
  expect(judgeMeasuredCost(report.usage).checks.length).toBeGreaterThan(0);

  const table = namespaceUsageReport(report.namespaces);
  expect(table).toContain('### Durable Object usage by namespace');
  expect(table).toContain('| ns-hub | 900 | 400.25 | 86 | 10 | 200 | 512 |');
  expect(table).toContain('| ns-room | 100 | 12.5 | 3 | 50 | 5 | 2048 |');
  expect(namespaceUsageReport([])).toBe('');

  const cost = judgeMeasuredCost(report.usage);
  const output = dailyCostOutput(window, report, cost);
  expect(output).toContain(costReport(cost));
  expect(output).toContain(table);
  expect(output).toContain(projectionReport(report.usage));
  expect(output).toContain(`${window.from} to ${window.to}: `);
});

const hourWindow = lastCompleteHour(Date.UTC(2026, 11, 21, 6, 12, 34));

function readHour(accounts: readonly unknown[], status = 200) {
  const sent: string[] = [];
  const answers = [...accounts];
  const usage = readCloudflareHourlyUsage({
    accountId: 'account',
    token: 'token',
    script: 'app-production',
    bucket: 'app-production',
    database: 'database',
    window: hourWindow,
    fetch: async (_url, init) => {
      sent.push(String(init?.body));
      return Response.json(answers.shift(), { status });
    },
  });
  return { usage, sent };
}

test('the hourly window is the last complete 60-minute UTC hour', () => {
  expect(hourWindow).toEqual({
    from: '2026-12-21T05:00:00Z',
    to: '2026-12-21T06:00:00Z',
  });
});

test('hourly usage queries datetime bounds and detects a spike', async () => {
  const { usage, sent } = readHour([
    account({
      objects: [
        { sum: { requests: 12_000 }, dimensions: { namespaceId: 'h' } },
      ],
    }),
    account({
      worker: [{ sum: { requests: 55_000, cpuTimeUs: 900_000_000 } }],
      database: [{ sum: { queryLatency: 45_000 } }],
      r2: [
        { sum: { requests: 1_500 }, dimensions: { actionType: 'PutObject' } },
        { sum: { requests: 4_000 }, dimensions: { actionType: 'GetObject' } },
        { sum: { requests: 20 }, dimensions: { actionType: 'DeleteObject' } },
      ],
    }),
    account({
      duration: [
        { sum: { duration: 400, rowsRead: 2_000, rowsWritten: 3_000 } },
      ],
      busiest: [{ sum: { activeTime: 1_800_000_000 } }],
    }),
  ]);
  const measured = await usage;
  expect(measured).toEqual({
    workerRequests: 55_000,
    workerCpuMs: 900_000,
    objectRequests: 12_000,
    objectGbSeconds: 400,
    objectRowsRead: 2_000,
    objectRowsWritten: 3_000,
    busiestObjectAwakeShare: 0.5,
    databaseBusiestMinuteMs: 45_000,
    r2ClassAOps: 1_500,
    r2ClassBOps: 4_000,
  });
  expect(sent).toHaveLength(3);
  expect(sent[0]).toContain('datetime_geq:$from,datetime_lt:$to');
  expect(sent[1]).toContain('datetime_geq:$from,datetime_lt:$to');
  expect(sent[1]).toContain('"database":"database"');
  expect(sent[2]).toContain('"namespaces":["h"]');
  const cost = judgeHourlyCost(measured);
  expect(cost.passed).toBe(false);
  expect(
    cost.checks.filter((check) => !check.passed).map((check) => check.name)
  ).toEqual(['Worker requests in the hour']);
});

test('hourly usage with zero Durable Object activity skips object lookup', async () => {
  const { usage, sent } = readHour([
    account({ objects: [] }),
    account({ worker: [], database: [], r2: [] }),
  ]);
  const measured = await usage;
  expect(sent).toHaveLength(2);
  expect(measured).toEqual({
    workerRequests: 0,
    workerCpuMs: 0,
    objectRequests: 0,
    objectGbSeconds: 0,
    objectRowsRead: 0,
    objectRowsWritten: 0,
    busiestObjectAwakeShare: 0,
    databaseBusiestMinuteMs: 0,
    r2ClassAOps: 0,
    r2ClassBOps: 0,
  });
  expect(judgeHourlyCost(measured).passed).toBe(true);
});
