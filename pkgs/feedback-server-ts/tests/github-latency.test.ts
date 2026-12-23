import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@pkgs/feedback-server-ts/bug-report-http-app';
import { GitHubBugReportRecords } from '@pkgs/feedback-server-ts/github-bug-report-records';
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
  options: { readonly historyScope?: object } = {}
) {
  return createBugReportHttpApp({
    store: {
      records: new GitHubBugReportRecords({
        http,
        token: 'secret-token',
        repository: 'team/app',
        environment: 'prd',
        apiOrigin: GITHUB,
        reportBaseUrl: `${ORIGIN}${BUG_REPORT_PATH}/reports`,
        ...(options.historyScope ? { historyScope: options.historyScope } : {}),
      }),
      attachments: objectStoreBugReportAttachments(
        new ObjectStoreImplInMemory()
      ),
    },
    clock,
    allowedOrigins: [ORIGIN],
    dailyLimitFor: () => Promise.resolve(null),
  });
}

function sendReport(
  app: ReturnType<typeof createBugReportHttpApp>,
  clock: Clock,
  index: number,
  reporterId = ALICE
): Promise<Response> {
  const form = new FormData();
  form.set(
    'report',
    JSON.stringify({
      schema: 'bug-report/v1',
      id: reportId(index),
      reporterId,
      description: `Bug number ${index}`,
      createdAt: new Date(clock.now()).toISOString(),
      debugInfo: { events: [], details: [] },
    })
  );
  form.append(
    'screenshot',
    new Blob([PNG], { type: 'image/png' }),
    'screenshot'
  );
  return app(
    new Request(`${ORIGIN}${BUG_REPORT_PATH}`, {
      method: 'POST',
      body: form,
      headers: { Origin: ORIGIN },
    })
  );
}

async function createGitHubRepo(startIso: string, seed = 1) {
  const { clock } = createHarnessClock({ startMs: Date.parse(startIso) });
  const gitHub = createRuntime({ clock: serviceClock(clock), seed });
  const http: HttpClient = {
    fetch: (input, init) => gitHub.fetch(new Request(input, init)),
  };
  await http.fetch(`${GITHUB}/__admin/github/repositories`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner: 'team', name: 'app' }),
  });
  return { clock, http };
}

test('GitHub lookup uses a bounded first page, parallelizes search once history exists, and finds older duplicates', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-01T10:00:00.000Z');
  const historyScope = {};
  const seeder = intake(http, clock, { historyScope });
  for (let index = 1; index <= 26; index++) {
    expect((await sendReport(seeder, clock, index)).status).toBe(201);
  }
  clock.advance(DAY_MS);
  expect((await sendReport(seeder, clock, 27)).status).toBe(201);

  const urls: string[] = [];
  const recentGate = Promise.withResolvers<undefined>();
  const searchStarted = Promise.withResolvers<undefined>();
  let recentFinished = false;
  let searchStartedWhileRecentPending = false;
  const observedHttp: HttpClient = {
    async fetch(input, init) {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      urls.push(url);
      if (
        url.includes('/repos/team/app/issues?') &&
        url.includes('per_page=25')
      ) {
        await recentGate.promise;
        const response = await http.fetch(input, init);
        recentFinished = true;
        return response;
      }
      if (url.includes('/search/issues?')) {
        searchStartedWhileRecentPending = !recentFinished;
        searchStarted.resolve(undefined);
      }
      return http.fetch(input, init);
    },
  };
  const fresh = intake(observedHttp, clock, { historyScope });
  const resendOld = sendReport(fresh, clock, 1);
  await searchStarted.promise;
  recentGate.resolve(undefined);
  expect((await resendOld).status).toBe(200);
  expect(searchStartedWhileRecentPending).toBe(true);
  expect(
    urls.some(
      (url) =>
        url.includes('/repos/team/app/issues?') && url.includes('per_page=25')
    )
  ).toBe(true);
});

test('high-volume daily count falls back to a since-scoped full page and includes UTC midnight reports', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-02T00:00:00.000Z', 2);
  const seeder = intake(http, clock);
  for (let index = 1; index <= 26; index++) {
    const reporter = index <= 20 ? ALICE : BOB;
    expect((await sendReport(seeder, clock, index, reporter)).status).toBe(201);
  }

  const urls: string[] = [];
  const records = new GitHubBugReportRecords({
    http: {
      fetch(input, init) {
        urls.push(
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url
        );
        return http.fetch(input, init);
      },
    },
    token: 'secret-token',
    repository: 'team/app',
    environment: 'prd',
    apiOrigin: GITHUB,
  });
  expect(await records.countOnDay('2026-03-02', ALICE)).toEqual({
    fromDevice: 20,
    total: 26,
  });
  expect(
    urls.some(
      (url) =>
        url.includes('/repos/team/app/issues?') &&
        url.includes('per_page=100') &&
        url.includes('since=2026-03-01T23%3A59%3A59.000Z')
    )
  ).toBe(true);
});
