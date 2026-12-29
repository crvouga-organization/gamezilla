import { describe, expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  BUG_REPORT_PATH,
  createBugReportHttpApp,
} from '@product/feedback-server/bug-report-http-app';
import { GitHubBugReportRecords } from '@product/feedback-server/github-bug-report-records';
import { createIndexedBugReportRecords } from '@product/feedback-server/indexed-bug-report-records';
import { objectStoreBugReportAttachments } from '@product/feedback-server/object-store-bug-reports';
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
  return { clock, gitHub, http };
}

function createApp(args: {
  readonly http: HttpClient;
  readonly store: ObjectStore;
  readonly clock: Clock;
  readonly indexed?: boolean;
  readonly dailyLimit?: number | null;
  readonly createId?: () => string;
  readonly onIndexError?: (error: unknown) => void;
}) {
  const github = new GitHubBugReportRecords({
    http: args.http,
    token: 'secret-token',
    repository: 'team/app',
    environment: 'prd',
    apiOrigin: GITHUB,
    reportBaseUrl: `${ORIGIN}${BUG_REPORT_PATH}/reports`,
  });
  const records =
    args.indexed === false
      ? github
      : createIndexedBugReportRecords({
          inner: github,
          store: args.store,
          clock: args.clock,
          createId: args.createId ?? (() => 'only-server'),
          ...(args.onIndexError ? { onIndexError: args.onIndexError } : {}),
        });
  return createBugReportHttpApp({
    store: {
      records,
      attachments: objectStoreBugReportAttachments(args.store),
    },
    clock: args.clock,
    allowedOrigins: [ORIGIN],
    ...(args.dailyLimit !== undefined
      ? { dailyLimitFor: async () => args.dailyLimit ?? null }
      : {}),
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

test('indexed bug report records eliminate GitHub reads for fresh developer sends and retries', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-02T10:00:00.000Z');
  const store = new ObjectStoreImplInMemory();
  const requests: { method: string; url: string }[] = [];
  const observedHttp: HttpClient = {
    fetch(input, init) {
      requests.push({ method: init?.method ?? 'GET', url: String(input) });
      return http.fetch(input, init);
    },
  };
  const app = createApp({
    http: observedHttp,
    store,
    clock,
    dailyLimit: null,
  });

  expect((await sendReport(app, clock, 1)).status).toBe(201);
  expect(requests.filter((r) => r.method !== 'POST')).toHaveLength(0);
  expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);

  expect((await sendReport(app, clock, 1)).status).toBe(200);
  expect((await sendReport(app, clock, 1, BOB)).status).toBe(409);
  expect(requests.filter((r) => r.method !== 'POST')).toHaveLength(0);
  expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
});

test('indexed records fall back to GitHub for pre-deploy retries and backfill receipt.json', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-02T10:00:00.000Z', 2);
  const store = new ObjectStoreImplInMemory();
  const legacyApp = createApp({
    http,
    store,
    clock,
    indexed: false,
    dailyLimit: null,
  });
  expect((await sendReport(legacyApp, clock, 1)).status).toBe(201);

  const reads: string[] = [];
  const observedHttp: HttpClient = {
    fetch(input, init) {
      if ((init?.method ?? 'GET') !== 'POST') reads.push(String(input));
      return http.fetch(input, init);
    },
  };
  const indexedApp = createApp({
    http: observedHttp,
    store,
    clock,
    dailyLimit: null,
  });

  expect((await sendReport(indexedApp, clock, 1)).status).toBe(200);
  expect(reads.length).toBeGreaterThan(0);

  const readsAfterBackfill = reads.length;
  expect((await sendReport(indexedApp, clock, 1)).status).toBe(200);
  expect((await sendReport(indexedApp, clock, 1, BOB)).status).toBe(409);
  expect(reads.length).toBe(readsAfterBackfill);
});

test('indexed records backfill today once from GitHub, enforce daily limits, and skip GitHub reads on subsequent sends and future days', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-02T10:00:00.000Z', 3);
  const store = new ObjectStoreImplInMemory();
  const legacyApp = createApp({ http, store, clock, indexed: false });
  for (let i = 1; i <= 19; i++) {
    expect((await sendReport(legacyApp, clock, i, ALICE)).status).toBe(201);
  }

  let githubGets = 0;
  const observedHttp: HttpClient = {
    fetch(input, init) {
      if ((init?.method ?? 'GET') !== 'POST') githubGets++;
      return http.fetch(input, init);
    },
  };
  const indexedApp = createApp({ http: observedHttp, store, clock });

  expect((await sendReport(indexedApp, clock, 20, ALICE)).status).toBe(201);
  expect(githubGets).toBe(1);

  expect((await sendReport(indexedApp, clock, 21, ALICE)).status).toBe(429);
  expect((await sendReport(indexedApp, clock, 22, BOB)).status).toBe(201);
  expect(githubGets).toBe(1);

  clock.advance(DAY_MS);
  expect((await sendReport(indexedApp, clock, 21, ALICE)).status).toBe(201);
  expect(githubGets).toBe(1);
});

test('post-record index write failure does not fail a created issue and retries still deduplicate', async () => {
  const { clock, http } = await createGitHubRepo('2026-03-02T10:00:00.000Z', 4);
  const backing = new ObjectStoreImplInMemory();
  let failReceiptWrite = true;
  const flakyStore: ObjectStore = {
    get: (key) => backing.get(key),
    head: (key) => backing.head(key),
    put(key, bytes, contentType) {
      if (failReceiptWrite && key.endsWith('/receipt.json')) {
        return Promise.reject(new Error('transient R2 write failure'));
      }
      return backing.put(key, bytes, contentType);
    },
    delete: (key) => backing.delete(key),
    deleteMany: (keys) => backing.deleteMany(keys),
    getUri: (key) => backing.getUri(key),
    listKeys: (prefix) => backing.listKeys(prefix),
    withPrefix: (prefix) => backing.withPrefix(prefix),
  };
  const indexErrors: unknown[] = [];
  const app = createApp({
    http,
    store: flakyStore,
    clock,
    dailyLimit: null,
    onIndexError: (err) => indexErrors.push(err),
  });

  expect((await sendReport(app, clock, 1)).status).toBe(201);
  expect(indexErrors).toHaveLength(1);

  failReceiptWrite = false;
  expect((await sendReport(app, clock, 1)).status).toBe(200);
});

describe('one report that reaches two servers at once', () => {
  async function twoServers() {
    const { clock, http } = await createGitHubRepo('2026-03-02T10:00:00.000Z');
    const store = new ObjectStoreImplInMemory();
    const filed: string[] = [];
    const countingHttp: HttpClient = {
      fetch(input, init) {
        if (init?.method === 'POST') filed.push(String(input));
        return http.fetch(input, init);
      },
    };
    const server = (name: string) =>
      createApp({
        http: countingHttp,
        store,
        clock,
        dailyLimit: null,
        createId: () => name,
      });
    return { clock, store, filed, first: server('one'), second: server('two') };
  }

  // regression: one-report-filed-by-two-servers
  test('is filed once, and a later try learns that it was received', async () => {
    const { clock, filed, first, second } = await twoServers();
    const answers = await Promise.all([
      sendReport(first, clock, 1),
      sendReport(second, clock, 1),
    ]);
    expect(filed.length).toBeLessThanOrEqual(1);
    for (const { status } of answers) expect([201, 503]).toContain(status);
    const later = await sendReport(second, clock, 1);
    expect([200, 201]).toContain(later.status);
    expect((await sendReport(first, clock, 1)).status).toBe(200);
    expect(filed).toHaveLength(1);
  });

  test('is filed by the other server once the first one gave up on it', async () => {
    const { clock, store, filed, second } = await twoServers();
    const reservation = `reports/${reportId(1)}/reservations/${clock.now() + 60_000}-gone`;
    await store.put(reservation, new Uint8Array(), 'text/plain');
    expect((await sendReport(second, clock, 1)).status).toBe(503);
    expect(filed).toEqual([]);
    clock.advance(60_000);
    expect((await sendReport(second, clock, 1)).status).toBe(201);
    expect(filed).toHaveLength(1);
  });

  test('is taken again when the shared store could not be read', async () => {
    const { clock, store, filed, second } = await twoServers();
    const list = spyOn(store, 'listKeys').mockRejectedValueOnce(
      new Error('store unavailable')
    );
    try {
      expect((await sendReport(second, clock, 1)).status).toBe(503);
      expect(filed).toEqual([]);
      expect((await sendReport(second, clock, 1)).status).toBe(201);
      expect(filed).toHaveLength(1);
    } finally {
      list.mockRestore();
    }
  });
});
