import { expect, test } from 'bun:test';
import {
  HOURLY_COST_LIMITS,
  type HourlyUsage,
  judgeHourlyCost,
  judgePlanetScaleCost,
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
  PLANETSCALE_SERVICE_TOKEN_ID: 'ps-token-id-secret',
  PLANETSCALE_SERVICE_TOKEN: 'ps-token-value-secret',
  PRODUCT_IDENTITY_JSON: JSON.stringify({
    external: { planetscaleOrganization: 'fixture-org' },
  }),
};

function fakeInvoices(data: readonly unknown[] = [], status = 200): Response {
  return Response.json(
    {
      type: 'list',
      current_page: 1,
      per_page: 100,
      next_page: null,
      next_page_url: null,
      prev_page: null,
      prev_page_url: null,
      data,
    },
    { status }
  );
}

function combinedFetch(options: {
  readonly accounts: readonly unknown[];
  readonly cfStatus?: number;
  readonly invoices?: readonly unknown[];
  readonly psStatus?: number;
  readonly psError?: string;
}) {
  const answers = [...options.accounts];
  return async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('https://api.planetscale.com/')) {
      if (options.psError !== undefined) throw new Error(options.psError);
      return fakeInvoices(options.invoices ?? [], options.psStatus ?? 200);
    }
    return Response.json(
      { data: { viewer: { accounts: [answers.shift()] } }, errors: null },
      { status: options.cfStatus ?? 200 }
    );
  };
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
  const psBreached = hourlyCostReport(judgeHourlyCost(QUIET_HOUR), WINDOW, {
    cost: judgePlanetScaleCost({
      currentPeriodSpendUsd: 75,
      unpaidSpendUsd: 75,
      overdueInvoiceCount: 0,
      invoiceCount: 1,
    }),
    latestInvoice: {
      billingPeriodStart: '2026-12-01T00:00:00Z',
      billingPeriodEnd: '2027-01-01T00:00:00Z',
      totalUsd: 75,
      paid: false,
      overdue: false,
    },
  });
  expect(psBreached).toContain('SPIKE DETECTED');
  expect(psBreached).toContain(
    'PlanetScale current-period invoice spend (USD)'
  );
  expect(psBreached).toContain('$75.00 (unpaid)');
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
        fetch: combinedFetch({
          accounts: spikeAnswers(requests),
          cfStatus: status,
        }),
        nowMs: () => NOW_MS,
        env: BASE_ENV,
        write: (text) => output.push(text),
      })
    ).toBe(expected);
    const rendered = output.join('');
    expect(rendered).not.toContain(BASE_ENV.CLOUDFLARE_ANALYTICS_TOKEN);
    expect(rendered).not.toContain(BASE_ENV.PLANETSCALE_SERVICE_TOKEN_ID);
    expect(rendered).not.toContain(BASE_ENV.PLANETSCALE_SERVICE_TOKEN);
  }
});

async function runAlertCase(item: {
  readonly name: string;
  readonly invoices?: readonly unknown[];
  readonly psStatus?: number;
  readonly psError?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly expected: number;
  readonly contains: string;
}) {
  const output: string[] = [];
  const code = await runHourlyCostAlert({
    fetch: combinedFetch({
      accounts: spikeAnswers(1000),
      ...(item.invoices === undefined ? {} : { invoices: item.invoices }),
      ...(item.psStatus === undefined ? {} : { psStatus: item.psStatus }),
      ...(item.psError === undefined ? {} : { psError: item.psError }),
    }),
    nowMs: () => NOW_MS,
    env: item.env ?? BASE_ENV,
    write: (text) => output.push(text),
  });
  const rendered = output.join('');
  expect(code, item.name).toBe(item.expected);
  expect(rendered, item.name).toContain(item.contains);
  expect(rendered, item.name).not.toContain('inv-private-');
  expect(rendered, item.name).not.toContain(
    BASE_ENV.PLANETSCALE_SERVICE_TOKEN_ID
  );
  expect(rendered, item.name).not.toContain(BASE_ENV.PLANETSCALE_SERVICE_TOKEN);
}

test('hourly cost evaluates PlanetScale invoice spend and overdue status', async () => {
  await runAlertCase({
    name: 'pending below limit passes',
    invoices: [
      {
        id: 'inv-private-1',
        billing_period_start: '2026-12-01T00:00:00Z',
        billing_period_end: '2027-01-01T00:00:00Z',
        total: '5.00',
        paid: false,
        overdue: false,
      },
    ],
    expected: 0,
    contains: 'within budget',
  });
  await runAlertCase({
    name: 'over monthly limit fails',
    invoices: [
      {
        id: 'inv-private-2',
        billing_period_start: '2026-12-01T00:00:00Z',
        billing_period_end: '2027-01-01T00:00:00Z',
        total: '55.00',
        paid: false,
        overdue: false,
      },
    ],
    expected: 1,
    contains: 'SPIKE DETECTED',
  });
  await runAlertCase({
    name: 'overdue invoice fails',
    invoices: [
      {
        id: 'inv-private-3',
        billing_period_start: '2026-11-01T00:00:00Z',
        billing_period_end: '2026-12-01T00:00:00Z',
        total: '5.00',
        paid: false,
        overdue: true,
      },
    ],
    expected: 1,
    contains: 'PlanetScale overdue invoices',
  });
});

test('hourly cost fails closed on PlanetScale HTTP errors, thrown secrets, or missing token', async () => {
  await runAlertCase({
    name: 'planetscale HTTP 500 fails closed',
    psStatus: 500,
    expected: 1,
    contains: 'could not be measured',
  });
  await runAlertCase({
    name: 'planetscale thrown error redacts secrets',
    psError: `failed with ${BASE_ENV.PLANETSCALE_SERVICE_TOKEN_ID}:${BASE_ENV.PLANETSCALE_SERVICE_TOKEN}`,
    expected: 1,
    contains: '[REDACTED]',
  });
  await runAlertCase({
    name: 'missing PlanetScale token fails closed',
    env: { ...BASE_ENV, PLANETSCALE_SERVICE_TOKEN: undefined },
    expected: 1,
    contains: 'PLANETSCALE_SERVICE_TOKEN is not set',
  });
});
