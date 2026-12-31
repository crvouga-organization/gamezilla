// @io-wall-ok network
import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  decodePublicAnswer,
  publicAnswerPath,
} from '@platform/sync-engine-results-shared/public-answers';
import { PUBLIC_QUESTIONS } from '@product/app-shell-shared/public-questions';
import {
  categoryScores,
  consoleErrorFailures,
  lighthouseFailures,
  performanceDiagnostics,
  recordAudit,
} from './lighthouse-audit';
import { startDistServer } from './lighthouse-dist-server';
import {
  auditRuns,
  ENTRY_POINTS,
  layoutShiftFailures,
} from './lighthouse-layout-shift';
import {
  consoleLineFailures,
  ROUTE_SIZES,
  routeShiftFailures,
  routeVisits,
} from './lighthouse-route-shift';

test('a Lighthouse report fails any category under 90', () => {
  const scores = categoryScores({
    categories: {
      performance: { score: 0.91 },
      accessibility: { score: 1 },
      'best-practices': { score: 1 },
      seo: { score: 0.89 },
    },
  });
  expect(scores).toEqual({
    performance: 91,
    accessibility: 100,
    'best-practices': 100,
    seo: 89,
  });
  expect(lighthouseFailures(scores)).toEqual(['seo 89 is below 90']);
});

test('a Lighthouse report with no score names why Lighthouse could not score it', () => {
  expect(() =>
    categoryScores({
      runtimeError: { code: 'NO_FCP', message: 'The page did not paint.' },
      categories: { performance: { score: null } },
    })
  ).toThrow('no performance score (NO_FCP: The page did not paint.)');
});

test('a report with no score names the audits that errored', () => {
  expect(() =>
    categoryScores({
      categories: { performance: { score: null } },
      audits: {
        'largest-contentful-paint': {
          scoreDisplayMode: 'error',
          errorMessage: 'NO_LCP',
        },
        'speed-index': { scoreDisplayMode: 'numeric', score: 1 },
      },
    })
  ).toThrow('no performance score (largest-contentful-paint: NO_LCP)');
});

async function assertApiEndpoints(baseUrl: string): Promise<void> {
  const health = await fetch(new URL('/api/health', baseUrl));
  expect(health.status).toBe(200);
  expect(health.headers.get('content-type')).toContain('application/json');
  expect(await health.json()).toEqual({ status: 'ok' });

  const anon = await fetch(new URL('/api/identity/anon/ensure', baseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: 'anon-1' }),
  });
  expect(anon.status).toBe(200);
  expect(await anon.json()).toEqual({
    userId: 'anon-1',
    accountId: 'anon-1',
    isAnon: true,
  });

  const recordings = await fetch(new URL('/api/tts/audio/index.json', baseUrl));
  expect(recordings.status).toBe(200);
  expect(await recordings.json()).toEqual([]);

  const logs = await fetch(new URL('/api/observability/v1/logs', baseUrl), {
    method: 'POST',
    body: '{}',
  });
  expect(logs.status).toBe(200);
  expect(await logs.json()).toEqual({});

  const sync = await fetch(new URL('/api/sync/state', baseUrl));
  expect(sync.status).toBe(200);
  expect(await sync.json()).toEqual({});

  const unknownApi = await fetch(new URL('/api/nonexistent', baseUrl));
  expect(unknownApi.status).toBe(404);
}

test('the audit server serves robots.txt, the app document, and mock APIs', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'lighthouse-dist-'));
  writeFileSync(
    join(dist, 'index.html'),
    '<!doctype html><title>Game</title><meta name="description" content="Play.">'
  );
  const site = await startDistServer(dist);
  try {
    expect(await (await fetch(`${site.url}robots.txt`)).text()).toBe(
      'User-agent: *\nAllow: /\n'
    );
    expect(await (await fetch(new URL('/play', site.url))).text()).toContain(
      'Play.'
    );
    await assertApiEndpoints(site.url);
  } finally {
    await site.close();
  }
});

test('the audit server replies cleanly to /api/query batches', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'lighthouse-dist-'));
  writeFileSync(
    join(dist, 'index.html'),
    '<!doctype html><title>Game</title><meta name="description" content="Play.">'
  );
  const site = await startDistServer(dist);
  try {
    const query = await fetch(new URL('/api/query', site.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        queries: [
          { id: 'q1' },
          { name: 'ownUser' },
          { name: 'recommendedSpaces' },
          { name: 'recommendedSpaces', lastHash: 'lh-empty' },
        ],
      }),
    });
    expect(query.status).toBe(200);
    expect(await query.json()).toEqual({
      responses: [
        { status: 'not_modified' },
        { status: 'ok', checkpoint: '1', hash: 'lh-empty', tables: {} },
        {
          status: 'ok',
          checkpoint: '1',
          hash: 'lh-empty',
          result: {
            value: { spaces: [] },
            sources: [],
            sourceAsOf: null,
            period: null,
          },
        },
        { status: 'not_modified' },
      ],
    });
  } finally {
    await site.close();
  }
});

const SLOW_REPORT: Parameters<typeof performanceDiagnostics>[0] = {
  audits: {
    'largest-contentful-paint': { score: 0.2, displayValue: '6.1 s' },
    'total-blocking-time': { score: 0.4, displayValue: '900 ms' },
    'unused-javascript': {
      score: 0,
      displayValue: 'Potential savings of 800 KiB',
      details: { overallSavingsMs: 1200.4 },
    },
    'bootup-time': {
      score: 1,
      details: {
        items: [
          { url: 'Unattributable', total: 12.6 },
          { url: 'http://127.0.0.1:1/assets/main-a.js?x=1', total: 800 },
        ],
      },
    },
    'network-requests': {
      score: 1,
      details: {
        items: [
          {
            url: 'http://127.0.0.1:1/api/query',
            statusCode: 200,
            transferSize: 512,
            networkRequestTime: 10.4,
            networkEndTime: 90.2,
          },
        ],
      },
    },
    'long-tasks': {
      score: 1,
      details: {
        items: [
          {
            url: 'http://127.0.0.1:1/assets/main-a.js',
            duration: 900.2,
            startTime: 3000,
          },
        ],
      },
    },
    metrics: {
      score: 1,
      details: { items: [{ observedLoad: 4200.4, observedLabel: 'x' }] },
    },
    'uses-text-compression': { score: 1, displayValue: 'fine' },
    'no-display-value': { score: 0 },
  },
};

test('a failing performance audit reports its metrics and what each slow audit costs', () => {
  expect(performanceDiagnostics(SLOW_REPORT)).toEqual([
    'largest-contentful-paint 6.1 s',
    'total-blocking-time 900 ms',
    'unused-javascript Potential savings of 800 KiB saves 1200 ms',
    'bootup-time Unattributable 13',
    'bootup-time /assets/main-a.js?x=1 800',
    'long-task /assets/main-a.js 900 ms at 3000 ms',
    'metrics observedLoad 4200',
    'requests 1 of which 0 hashed scripts totalling 0 B',
    'request 200 /api/query 512 B at 10-90 ms',
  ]);
});

test('a failing performance audit shows when the main thread was busy and what the console reported', () => {
  expect(
    performanceDiagnostics({
      audits: {
        'main-thread-tasks': {
          score: 1,
          details: {
            items: [
              { duration: 300, startTime: 100 },
              { duration: 200.4, startTime: 900 },
              { duration: 50, startTime: 12_400 },
              { duration: 900, startTime: -4_000 },
            ],
          },
        },
        'errors-in-console': {
          score: 0,
          details: {
            items: [
              {
                description: 'SharedWorker handshake timed out',
                sourceLocation: {
                  url: 'http://127.0.0.1:1/assets/main-a.js',
                  line: 7,
                },
              },
            ],
          },
        },
      },
    })
  ).toEqual([
    'main-thread task 900 ms at -4000 ms',
    'main-thread task 300 ms at 100 ms',
    'main-thread task 200 ms at 900 ms',
    'main-thread task 50 ms at 12400 ms',
    'busy 0-1 s 500 ms',
    'busy 12-13 s 50 ms',
    'console /assets/main-a.js:7 SharedWorker handshake timed out',
    'requests 0 of which 0 hashed scripts totalling 0 B',
  ]);
});

function auditedWith(shift: number | undefined) {
  return auditRuns().map(({ name }, index) => ({
    name,
    report: {
      audits: {
        'cumulative-layout-shift':
          index === 1 && shift === undefined
            ? {}
            : { numericValue: index === 1 ? (shift ?? 0) : 0 },
      },
    },
  }));
}

test('a layout shift of exactly zero in every run passes', () => {
  expect(layoutShiftFailures(auditedWith(0))).toEqual([]);
});

test('any raw layout shift in any one run fails, however small', () => {
  expect(layoutShiftFailures(auditedWith(0.0000001))).toEqual([
    '/ mobile run 2 has a cumulative layout shift of 1e-7, not 0',
  ]);
  expect(layoutShiftFailures(auditedWith(-0.1))).toHaveLength(1);
});

test('a run that did not measure layout shift, or never ran, fails', () => {
  expect(layoutShiftFailures(auditedWith(undefined))).toEqual([
    '/ mobile run 2 did not measure cumulative-layout-shift',
  ]);
  expect(layoutShiftFailures(auditedWith(Number.NaN))).toHaveLength(1);
  expect(layoutShiftFailures([])).toHaveLength(auditRuns().length);
  expect(
    layoutShiftFailures(auditRuns().map(({ name }) => ({ name, report: {} })))
  ).toHaveLength(auditRuns().length);
});

test('every entry point is audited, home repeatedly and on both form factors', () => {
  const runs = auditRuns();
  for (const path of ENTRY_POINTS)
    expect(runs.some((run) => run.path === path)).toBe(true);
  expect(
    runs.filter(({ path, form }) => path === '/' && form === 'mobile')
  ).toHaveLength(3);
  expect(runs.some(({ form }) => form === 'desktop')).toBe(true);
  expect(new Set(runs.map(({ file }) => file)).size).toBe(runs.length);
});

test('every route is visited at every size, and visiting none fails', async () => {
  expect(routeVisits(['/', '/more'])).toHaveLength(2 * ROUTE_SIZES.length);
  expect(await routeShiftFailures('http://127.0.0.1:1', [])).toEqual([
    'no app route was visited',
  ]);
});

// regression: lighthouse-lost-trace-failed-the-audit
test('only a recording that lost its navigation is made again', async () => {
  const run = async (codes: readonly number[], error: string) => {
    let attempts = 0;
    const outcome = await recordAudit(
      () => Promise.resolve(codes[attempts++] ?? 0),
      () => error
    ).then(
      () => 'recorded',
      () => 'failed'
    );
    return { attempts, outcome };
  };
  expect(await run([1, 0], 'NO_NAVSTART')).toEqual({
    attempts: 2,
    outcome: 'recorded',
  });
  expect(await run([1, 1, 1, 1], 'NO_NAVSTART')).toEqual({
    attempts: 3,
    outcome: 'failed',
  });
  expect(await run([1, 0], 'NO_FCP')).toEqual({
    attempts: 1,
    outcome: 'failed',
  });
});

test('browser console errors fail Lighthouse audits and route checks fail on warnings or errors', () => {
  expect(
    consoleErrorFailures([
      {
        name: '/ mobile run 1',
        report: {
          audits: {
            'errors-in-console': { score: 1, details: { items: [] } },
          },
        },
      },
    ])
  ).toEqual([]);
  expect(
    consoleErrorFailures([
      {
        name: '/ mobile run 1',
        report: {
          audits: {
            'errors-in-console': {
              score: 0,
              details: {
                items: [
                  {
                    description: 'Unhandled rejection',
                    sourceLocation: {
                      url: 'http://127.0.0.1:1/assets/main.js',
                      line: 12,
                    },
                  },
                ],
              },
            },
          },
        },
      },
    ])
  ).toEqual([
    '/ mobile run 1 logged browser console error: /assets/main.js:12 Unhandled rejection',
  ]);
  expect(
    consoleLineFailures([
      '[info] started',
      '[warn] [STRICT_READ_UNTRACKED] reactive read',
      '[error] uncaught failure',
    ])
  ).toEqual([
    'browser console [warn] [STRICT_READ_UNTRACKED] reactive read',
    'browser console [error] uncaught failure',
  ]);
});

test('the audit server answers every question the app asks before sign-in', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'lighthouse-dist-'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Game</title>');
  const site = await startDistServer(dist);
  try {
    for (const question of PUBLIC_QUESTIONS) {
      const answer = await fetch(new URL(publicAnswerPath(question), site.url));
      expect(answer.status).toBe(200);
      expect(decodePublicAnswer(await answer.text()).tables).toEqual({});
    }
  } finally {
    await site.close();
  }
});

test('the audit names each reason the page cannot be kept for Back and Forward', () => {
  const lines = performanceDiagnostics({
    audits: {
      'bf-cache': {
        score: 0,
        displayValue: '2 failure reasons',
        details: {
          items: [
            {
              reason: 'Pages that use SharedWorker are not yet eligible.',
              failureType: 'Pending browser support',
            },
            {
              reason: 'Pages whose main resource has cache-control:no-store.',
              failureType: 'Actionable',
            },
          ],
        },
      },
    },
  });
  expect(lines).toContain(
    'bf-cache Pending browser support: Pages that use SharedWorker are not yet eligible.'
  );
  expect(lines).toContain(
    'bf-cache Actionable: Pages whose main resource has cache-control:no-store.'
  );
});
