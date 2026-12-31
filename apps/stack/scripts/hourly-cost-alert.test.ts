import { expect, test } from 'bun:test';
import {
  HOURLY_COST_LIMITS,
  type HourlyUsage,
  judgeHourlyCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import {
  HOURLY_ALERT_COOLDOWN_MS,
  HOURLY_COST_LABEL,
  HOURLY_COST_MARKER,
  hourlyCostIssueBody,
  hourlyCostIssueTitle,
  hourlyCostReport,
  planHourlyCostIssue,
  runHourlyCostAlert,
} from './hourly-cost-alert';

const WINDOW = {
  from: '2026-12-21T05:00:00Z',
  to: '2026-12-21T06:00:00Z',
};
const NOW_MS = Date.UTC(2026, 11, 21, 6, 10, 0);
const RUN_URL = 'https://github.com/owner/repo/actions/runs/42';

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
  GH_TOKEN: 'gh-secret-token',
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_RUN_ID: '42',
  GITHUB_RUN_ATTEMPT: '1',
  CI_TRIAGE_OWNER: 'oncall',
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

test('planHourlyCostIssue creates and updates deduped spike issues', () => {
  const ok = judgeHourlyCost(QUIET_HOUR);
  expect(
    planHourlyCostIssue({
      cost: ok,
      window: WINDOW,
      open: [],
      closed: [],
      nowMs: NOW_MS,
      runUrl: null,
    })
  ).toEqual({ kind: 'none' });

  const spike = judgeHourlyCost(SPIKE_HOUR);
  expect(hourlyCostIssueTitle(spike)).toBe(
    'Hourly Cloudflare cost spike in prd: Worker requests in the hour'
  );
  const created = planHourlyCostIssue({
    cost: spike,
    window: WINDOW,
    open: [],
    closed: [],
    nowMs: NOW_MS,
    runUrl: RUN_URL,
  });
  expect(created.kind).toBe('create');
  const sameBody = hourlyCostIssueBody({
    cost: spike,
    window: WINDOW,
    runUrl: RUN_URL,
  });
  expect(sameBody).toContain(HOURLY_COST_MARKER);
  expect(
    planHourlyCostIssue({
      cost: spike,
      window: WINDOW,
      open: [
        { number: 7, body: `${HOURLY_COST_MARKER}\nold`, closedAtMs: null },
      ],
      closed: [],
      nowMs: NOW_MS,
      runUrl: null,
    })
  ).toMatchObject({ kind: 'update', number: 7 });
});

test('planHourlyCostIssue dedupes identical bodies and honors cooldown', () => {
  const spike = judgeHourlyCost(SPIKE_HOUR);
  const sameBody = hourlyCostIssueBody({
    cost: spike,
    window: WINDOW,
    runUrl: RUN_URL,
  });
  expect(
    planHourlyCostIssue({
      cost: spike,
      window: WINDOW,
      open: [{ number: 7, body: sameBody, closedAtMs: null }],
      closed: [],
      nowMs: NOW_MS,
      runUrl: RUN_URL,
    })
  ).toEqual({ kind: 'none' });
  expect(
    planHourlyCostIssue({
      cost: spike,
      window: WINDOW,
      open: [],
      closed: [
        {
          number: 8,
          body: HOURLY_COST_MARKER,
          closedAtMs: NOW_MS - HOURLY_ALERT_COOLDOWN_MS + 1,
        },
      ],
      nowMs: NOW_MS,
      runUrl: null,
    })
  ).toEqual({ kind: 'cooldown', number: 8 });
  expect(
    planHourlyCostIssue({
      cost: spike,
      window: WINDOW,
      open: [],
      closed: [
        {
          number: 8,
          body: HOURLY_COST_MARKER,
          closedAtMs: NOW_MS - HOURLY_ALERT_COOLDOWN_MS - 1,
        },
      ],
      nowMs: NOW_MS,
      runUrl: null,
    }).kind
  ).toBe('create');
});

test('runHourlyCostAlert exits 0 without invoking gh on a quiet hour', async () => {
  const output: string[] = [];
  const ghCalls: string[][] = [];
  const outcome = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers(1_000)),
      gh: (args) => {
        ghCalls.push([...args]);
        return '[]';
      },
      nowMs: () => NOW_MS,
      env: BASE_ENV,
      write: (text) => output.push(text),
    },
    { dryRun: false }
  );
  expect(outcome).toEqual({ passed: true, exitCode: 0, action: 'none' });
  expect(ghCalls).toEqual([]);
  const printed = output.join('');
  expect(printed).toContain('within budget');
  expect(printed).not.toContain('cf-secret-token');
  expect(printed).not.toContain('gh-secret-token');
  expect(printed).not.toContain('account-secret-id');
});

test('runHourlyCostAlert dry-run reports a breach and skips gh', async () => {
  const output: string[] = [];
  const ghCalls: string[][] = [];
  const outcome = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: (args) => {
        ghCalls.push([...args]);
        return '[]';
      },
      nowMs: () => NOW_MS,
      env: { ...BASE_ENV, GH_TOKEN: undefined },
      write: (text) => output.push(text),
    },
    { dryRun: true }
  );
  expect(outcome).toEqual({ passed: false, exitCode: 1, action: 'dry-run' });
  expect(ghCalls).toEqual([]);
  expect(output.join('')).toContain('dry-run skipped issue sync');
});

test('runHourlyCostAlert opens and updates deduped issues', async () => {
  const createCalls: { args: string[]; input: string | undefined }[] = [];
  const created = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: (args, input) => {
        createCalls.push({ args: [...args], input });
        return args[1] === 'list' ? '[]' : '';
      },
      nowMs: () => NOW_MS,
      env: BASE_ENV,
      write: () => undefined,
    },
    { dryRun: false }
  );
  expect(created).toEqual({ passed: false, exitCode: 0, action: 'create' });
  const createCall = createCalls.find(
    (call) => call.args[0] === 'issue' && call.args[1] === 'create'
  );
  expect(createCall?.args).toContain(HOURLY_COST_LABEL);
  expect(createCall?.args).toContain('--assignee');
  expect(createCall?.input).toContain(HOURLY_COST_MARKER);
  expect(createCall?.input).not.toContain('cf-secret-token');
  expect(createCall?.input).not.toContain('gh-secret-token');

  const updateCalls: string[][] = [];
  const updated = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: (args) => {
        updateCalls.push([...args]);
        if (
          args[1] === 'list' &&
          args[args.indexOf('--state') + 1] === 'open'
        ) {
          return JSON.stringify([
            {
              number: 11,
              body: `${HOURLY_COST_MARKER}\nprevious`,
              closedAt: null,
            },
          ]);
        }
        return '[]';
      },
      nowMs: () => NOW_MS,
      env: { ...BASE_ENV, CI_TRIAGE_OWNER: undefined },
      write: () => undefined,
    },
    { dryRun: false }
  );
  expect(updated).toEqual({ passed: false, exitCode: 0, action: 'update' });
  expect(
    updateCalls.some((args) => args[1] === 'edit' && args[2] === '11')
  ).toBe(true);
});

test('runHourlyCostAlert skips unchanged and recently closed issues', async () => {
  const existingBody = hourlyCostIssueBody({
    cost: judgeHourlyCost(SPIKE_HOUR),
    window: WINDOW,
    runUrl: `${RUN_URL}/attempts/1`,
  });
  const unchanged = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: (args) => {
        if (
          args[1] === 'list' &&
          args[args.indexOf('--state') + 1] === 'open'
        ) {
          return JSON.stringify([
            { number: 11, body: existingBody, closedAt: null },
          ]);
        }
        return '[]';
      },
      nowMs: () => NOW_MS,
      env: BASE_ENV,
      write: () => undefined,
    },
    { dryRun: false }
  );
  expect(unchanged).toEqual({ passed: false, exitCode: 0, action: 'none' });

  const cooled = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: (args) => {
        if (
          args[1] === 'list' &&
          args[args.indexOf('--state') + 1] === 'closed'
        ) {
          return JSON.stringify([
            {
              number: 12,
              body: HOURLY_COST_MARKER,
              closedAt: new Date(NOW_MS - 60_000).toISOString(),
            },
          ]);
        }
        return '[]';
      },
      nowMs: () => NOW_MS,
      env: BASE_ENV,
      write: () => undefined,
    },
    { dryRun: false }
  );
  expect(cooled).toEqual({ passed: false, exitCode: 0, action: 'cooldown' });
});

test('runHourlyCostAlert fails closed on missing GH_TOKEN or fetch error', async () => {
  const missingTokenOutput: string[] = [];
  const missingToken = await runHourlyCostAlert(
    {
      fetch: cfResponse(spikeAnswers()),
      gh: () => '[]',
      nowMs: () => NOW_MS,
      env: { ...BASE_ENV, GH_TOKEN: '' },
      write: (text) => missingTokenOutput.push(text),
    },
    { dryRun: false }
  );
  expect(missingToken).toEqual({ passed: false, exitCode: 1, action: 'error' });
  expect(missingTokenOutput.join('')).toContain('GH_TOKEN is not set');

  const fetchErrorOutput: string[] = [];
  const fetchError = await runHourlyCostAlert(
    {
      fetch: cfResponse([{}], 403),
      gh: () => '[]',
      nowMs: () => NOW_MS,
      env: BASE_ENV,
      write: (text) => fetchErrorOutput.push(text),
    },
    { dryRun: false }
  );
  expect(fetchError).toEqual({ passed: false, exitCode: 1, action: 'error' });
  expect(fetchErrorOutput.join('')).toContain('HTTP 403');
});
