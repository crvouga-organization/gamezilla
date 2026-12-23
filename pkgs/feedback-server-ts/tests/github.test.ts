import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@pkgs/feedback-server-ts/bug-report-http-app';
import { GitHubBugReportRecords } from '@pkgs/feedback-server-ts/github-bug-report-records';
import { isRecord } from '@pkgs/feedback-server-ts/json-records';
import { objectStoreBugReportAttachments } from '@pkgs/feedback-server-ts/object-store-bug-reports';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createRuntime } from 'emulates/github';

const ORIGIN = 'https://app.example';
const GITHUB = 'http://github.mock';
const ALICE = '22222222-2222-4222-8222-222222222222';
const BOB = '33333333-3333-4333-8333-333333333333';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DAY_MS = 24 * 60 * 60_000;

function reportId(index: number): string {
  return `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`;
}

type Issue = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: string;
  readonly labels: readonly { readonly name: string }[];
};

function serviceClock(clock: Clock) {
  return {
    now: () => clock.now(),
    set: () => undefined,
    advance: () => undefined,
    freeze: () => undefined,
    unfreeze: () => undefined,
    reset: () => undefined,
    state: () => ({ now: clock.now(), frozen: false, offsetMs: 0 }),
  };
}

function intake(
  http: HttpClient,
  clock: Clock,
  options: {
    readonly repository?: string;
    readonly environment?: string;
    readonly requestScope?: object;
  } = {}
) {
  return createBugReportHttpApp({
    requestScope: options.requestScope ?? {},
    store: {
      records: new GitHubBugReportRecords({
        http,
        token: 'secret-token',
        repository: options.repository ?? 'team/app',
        environment: options.environment ?? 'prd',
        apiOrigin: GITHUB,
        reportBaseUrl: `${ORIGIN}${BUG_REPORT_PATH}/reports`,
      }),
      attachments: objectStoreBugReportAttachments(
        new ObjectStoreImplInMemory()
      ),
    },
    clock,
    allowedOrigins: [ORIGIN],
  });
}

type App = ReturnType<typeof intake>;

function reportForm(index: number, reporterId: string, clock: Clock): FormData {
  const form = new FormData();
  form.set(
    'report',
    JSON.stringify({
      schema: 'bug-report/v1',
      id: reportId(index),
      reporterId,
      description: 'The board froze',
      createdAt: new Date(clock.now()).toISOString(),
      debugInfo: { events: [], details: [] },
    })
  );
  form.append(
    'screenshot',
    new Blob([PNG], { type: 'image/png' }),
    'screenshot'
  );
  return form;
}

function sendFor(app: App, clock: Clock) {
  return (
    index = 1,
    options: {
      readonly reporterId?: string;
      readonly to?: (request: Request) => Promise<Response>;
    } = {}
  ): Promise<Response> =>
    (options.to ?? app)(
      new Request(`${ORIGIN}${BUG_REPORT_PATH}`, {
        method: 'POST',
        body: reportForm(index, options.reporterId ?? ALICE, clock),
        headers: { Origin: ORIGIN },
      })
    );
}

function isLabel(value: unknown): boolean {
  return isRecord(value) && typeof value['name'] === 'string';
}

function isIssue(value: unknown): value is Issue {
  const labels = isRecord(value) ? value['labels'] : undefined;
  return (
    isRecord(value) &&
    typeof value['number'] === 'number' &&
    typeof value['title'] === 'string' &&
    typeof value['body'] === 'string' &&
    typeof value['state'] === 'string' &&
    Array.isArray(labels) &&
    labels.every(isLabel)
  );
}

async function openIssues(http: HttpClient): Promise<readonly Issue[]> {
  const response = await http.fetch(
    `${GITHUB}/repos/team/app/issues?labels=bug-report&state=open&per_page=100`,
    { headers: { Authorization: 'Bearer secret-token' } }
  );
  const issues: unknown = await response.json();
  if (!Array.isArray(issues) || !issues.every(isIssue))
    throw new Error('GitHub listed something other than issues');
  return issues;
}

async function backend(repository = 'team/app') {
  const { clock } = createHarnessClock({
    startMs: Date.parse('2026-03-02T10:00:00.000Z'),
  });
  const gitHub = createRuntime({ clock: serviceClock(clock), seed: 1 });
  const http: HttpClient = {
    fetch: (input, init) => gitHub.fetch(new Request(input, init)),
  };
  await http.fetch(`${GITHUB}/__admin/github/repositories`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner: 'team', name: 'app' }),
  });
  const app = intake(http, clock, { repository });
  return {
    app,
    clock,
    gitHub,
    http,
    send: sendFor(app, clock),
    openBugReports: () => openIssues(http),
    health: () => app(new Request(`${ORIGIN}${BUG_REPORT_PATH}/health`)),
  };
}

test('duplicate and daily limit checks share one GitHub listing per submission', async () => {
  const { clock, http, openBugReports } = await backend();
  const listings: string[] = [];
  const app = intake(
    {
      fetch(input, init) {
        if (init?.method !== 'POST')
          listings.push(
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.href
                : input.url
          );
        return http.fetch(input, init);
      },
    },
    clock
  );
  const send = sendFor(app, clock);
  expect((await send()).status).toBe(201);
  expect(listings).toHaveLength(1);
  expect((await send()).status).toBe(200);
  expect(listings).toHaveLength(2);
  expect(await openBugReports()).toHaveLength(1);
});

test('a failed GitHub listing is retried on the next submission', async () => {
  const { gitHub, send, openBugReports } = await backend();
  gitHub.faults.add({ id: 'outage', method: 'GET', status: 503 });
  expect((await send()).status).toBe(503);
  gitHub.faults.remove('outage');
  expect(await openBugReports()).toHaveLength(0);
  expect((await send()).status).toBe(201);
  expect(await openBugReports()).toHaveLength(1);
});

test('a bug report sent to the intake is an open, labelled issue on GitHub', async () => {
  const { app, send, openBugReports } = await backend();
  expect((await send()).status).toBe(201);
  const [issue, ...others] = await openBugReports();
  expect(others).toHaveLength(0);
  expect(issue?.title).toBe('Feedback: The board froze');
  expect(issue?.labels.map((label) => label.name).sort()).toEqual([
    'bug',
    'bug-report',
    'env:prd',
  ]);
  expect(issue?.body).toContain('The board froze');
  expect(issue?.body).not.toContain('secret-token');
  const screenshot = /!\[Screenshot 1\]\(([^)]+)\)/.exec(issue?.body ?? '');
  const read = await app(new Request(screenshot?.[1] ?? ''));
  expect(new Uint8Array(await read.arrayBuffer())).toEqual(PNG);
  const full = /nothing cut short: (\S+)/.exec(issue?.body ?? '');
  expect((await app(new Request(full?.[1] ?? ''))).status).toBe(200);
});

test('a bug report sent again is still one issue on GitHub', async () => {
  const { send, openBugReports } = await backend();
  await send();
  expect((await send()).status).toBe(200);
  expect(await openBugReports()).toHaveLength(1);
});

test('a bug report GitHub would not take is taken once GitHub is back', async () => {
  const { gitHub, send, health, openBugReports } = await backend();
  gitHub.faults.add({ id: 'outage', method: 'POST', status: 503 });
  expect((await send()).status).toBe(503);
  expect((await health()).status).toBe(503);
  gitHub.faults.remove('outage');
  expect(await (await health()).json()).toEqual({ receiving: true });
  expect((await send()).status).toBe(201);
  expect(await openBugReports()).toHaveLength(1);
});

test('asking whether bug reports are received opens no issue', async () => {
  const { health, openBugReports } = await backend();
  expect(await (await health()).json()).toEqual({ receiving: true });
  expect(await openBugReports()).toHaveLength(0);
});

test('a repository GitHub does not have is not receiving', async () => {
  const { send, health } = await backend('team/elsewhere');
  expect((await health()).status).toBe(503);
  expect((await send()).status).toBe(503);
});

test('a bug report sent again to a Worker that remembers nothing is still one issue', async () => {
  const { clock, http, send, openBugReports } = await backend();
  expect((await send()).status).toBe(201);
  const fresh = intake(http, clock);
  expect((await send(1, { to: fresh })).status).toBe(200);
  expect((await send(1, { reporterId: BOB, to: fresh })).status).toBe(409);
  expect(await openBugReports()).toHaveLength(1);
});

test("a device's daily limit is counted from GitHub, per environment", async () => {
  const { clock, http, send, openBugReports } = await backend();
  for (let index = 1; index <= 20; index++)
    expect((await send(index)).status).toBe(201);
  expect((await send(21, { to: intake(http, clock) })).status).toBe(429);
  expect((await send(22, { reporterId: BOB })).status).toBe(201);
  const dev = intake(http, clock, { environment: 'dev' });
  expect((await send(23, { to: dev })).status).toBe(201);
  clock.advance(DAY_MS);
  expect((await send(21, { to: intake(http, clock) })).status).toBe(201);
  expect(await openBugReports()).toHaveLength(23);
}, 30_000);

test('the health address names what is not ready', async () => {
  const { clock, http } = await backend();
  const app = createBugReportHttpApp({
    store: {
      records: new GitHubBugReportRecords({
        http,
        token: 'secret-token',
        repository: 'team/app',
        environment: 'prd',
        apiOrigin: GITHUB,
      }),
      attachments: {
        put: () => Promise.reject(new Error('unreachable')),
        get: () => Promise.reject(new Error('unreachable')),
        check: () => Promise.reject(new Error('unreachable')),
      },
    },
    clock,
    allowedOrigins: [ORIGIN],
  });
  const health = await app(new Request(`${ORIGIN}${BUG_REPORT_PATH}/health`));
  expect(health.status).toBe(503);
  expect(await health.json()).toEqual({
    receiving: false,
    reason: 'the attachment store is unreachable',
  });
});

test('extra factory labels from the labels callback are deduplicated and applied to the GitHub issue', async () => {
  const { clock, http, send, openBugReports } = await backend();
  const labelled = createBugReportHttpApp({
    store: {
      records: new GitHubBugReportRecords({
        http,
        token: 'secret-token',
        repository: 'team/app',
        environment: 'prd',
        apiOrigin: GITHUB,
        reportBaseUrl: `${ORIGIN}${BUG_REPORT_PATH}/reports`,
        labels: () => ['type-visual-polish', 'has-visuals', 'bug'],
      }),
      attachments: objectStoreBugReportAttachments(
        new ObjectStoreImplInMemory()
      ),
    },
    clock,
    allowedOrigins: [ORIGIN],
  });
  expect((await send(1, { to: labelled })).status).toBe(201);
  const [issue] = await openBugReports();
  expect(issue?.labels.map((label) => label.name).sort()).toEqual([
    'bug',
    'bug-report',
    'env:prd',
    'has-visuals',
    'type-visual-polish',
  ]);
});

function annotatedForm(clock: Clock): FormData {
  const form = new FormData();
  form.set(
    'report',
    JSON.stringify({
      schema: 'bug-report/v1',
      id: reportId(99),
      reporterId: ALICE,
      description: '#1: Clipped button on mobile',
      category: 'ui',
      annotations: [
        {
          index: 1,
          subject: {
            testIds: ['play-cta', 'lobby'],
            component: 'Button',
            screen: 'lobby',
            name: 'Start match',
            role: 'button',
            box: { x: 16, y: 740, width: 358, height: 48 },
            viewport: { width: 390, height: 844 },
            pointer: null,
            selectedText: null,
          },
          note: 'Clipped behind safe area',
        },
      ],
      createdAt: new Date(clock.now()).toISOString(),
      debugInfo: {
        events: [],
        details: [
          {
            name: 'app',
            status: 'available',
            value: { path: '/spaces/home', screens: ['lobby'] },
          },
          {
            name: 'device',
            status: 'available',
            value: {
              agent: 'Mobile Safari',
              width: 390,
              height: 844,
              theme: 'dark',
              platform: 'ios-capacitor',
            },
          },
        ],
      },
    })
  );
  form.append('screenshot', new Blob([PNG], { type: 'image/png' }), 's1.png');
  form.append('screenshot', new Blob([PNG], { type: 'image/png' }), 's2.png');
  return form;
}

test('end-to-end intake with category, multi-pin annotations, and parallel screenshots produces a factory-ready issue', async () => {
  const { app, clock, openBugReports } = await backend();
  const res = await app(
    new Request(`${ORIGIN}${BUG_REPORT_PATH}`, {
      method: 'POST',
      body: annotatedForm(clock),
      headers: { Origin: ORIGIN },
    })
  );
  expect(res.status).toBe(201);
  const [issue] = await openBugReports();
  expect(issue?.body).toContain('**Kind** `UI polish`');
  expect(issue?.body).toContain('**#1** Name `Start match`');
  expect(issue?.body).toContain('Theme `dark` · Platform `ios-capacitor`');
  expect(issue?.body).toContain('![Screenshot 1](');
  expect(issue?.body).toContain('![Screenshot 2](');
});

test('overlapping independent submissions never reuse another submission’s listing', async () => {
  const { clock, http } = await backend();
  let reads = 0;
  const app = intake(
    {
      fetch(input, init) {
        if (init?.method !== 'POST') reads++;
        return http.fetch(input, init);
      },
    },
    clock
  );
  const send = sendFor(app, clock);
  const results = await Promise.all([send(1), send(2)]);
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect(reads).toBe(2);
});

test('worker requests retry pending reports without borrowing another request’s I/O', async () => {
  const { clock, http, openBugReports } = await backend();
  const requestScope = {};
  const send = () => sendFor(intake(http, clock, { requestScope }), clock);
  const results = await Promise.all([
    send()(1),
    send()(1),
    send()(1, { reporterId: BOB }),
  ]);
  expect(results.map((r) => r.status)).toEqual([201, 503, 503]);
  expect((await send()(1)).status).toBe(200);
  expect((await send()(1, { reporterId: BOB })).status).toBe(409);
  expect(await openBugReports()).toHaveLength(1);
});

test('a delayed read cannot create a second issue after a worker claim expires', async () => {
  const { clock, http, openBugReports } = await backend();
  const requestScope = {};
  const started = Promise.withResolvers<undefined>();
  const resume = Promise.withResolvers<undefined>();
  const delayed = intake(
    {
      async fetch(input, init) {
        const response = await http.fetch(input, init);
        if (init?.method !== 'POST') {
          started.resolve(undefined);
          await resume.promise;
        }
        return response;
      },
    },
    clock,
    { requestScope }
  );
  const original = sendFor(delayed, clock)();
  await started.promise;
  clock.advance(301_000);
  const retry = await sendFor(intake(http, clock, { requestScope }), clock)();
  resume.resolve(undefined);
  expect(retry.status).toBe(201);
  expect((await original).status).toBe(503);
  expect(await openBugReports()).toHaveLength(1);
});
