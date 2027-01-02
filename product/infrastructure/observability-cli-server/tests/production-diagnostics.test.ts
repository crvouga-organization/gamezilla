import { expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import {
  diagnosticsEnd,
  planetScaleTarget,
  saveHangQueries,
  summarizeIndexMetadata,
  summarizeTraceHits,
} from '../src/production-diagnostics';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';
import { archiveTraces, otlpSpan } from './archive-fixture';

const end = '2026-12-07T00:37:15Z';
const now = Date.parse(end);
const identity = JSON.stringify({
  technical: { namespace: 'product' },
  external: { planetscaleOrganization: 'account' },
});

test('fixed production windows accept UTC seconds and reject malformed or out-of-range ends', () => {
  const seconds = diagnosticsEnd(end, now);
  expect(diagnosticsEnd('', now)).toBe(seconds);
  expect(() => diagnosticsEnd('2026-11-30T00:37:14Z', now)).toThrow();
  expect(() => diagnosticsEnd('2026-12-07T00:37:16Z', now)).toThrow();
  expect(() => diagnosticsEnd('2026-11-31T00:37:15Z', now)).toThrow();
  expect(() => diagnosticsEnd(end.concat('&q={true}'), now)).toThrow();
  const queries = saveHangQueries(seconds);
  expect(
    queries.map((query) => [query.seconds, query.condition, query.window])
  ).toEqual([
    [300, 'slower than 1 s', { startMs: now - 300_000, endMs: now }],
    [300, 'failed', { startMs: now - 300_000, endMs: now }],
    [3600, 'slower than 1 s', { startMs: now - 3_600_000, endMs: now }],
    [3600, 'failed', { startMs: now - 3_600_000, endMs: now }],
  ]);
});

test('catalog metadata and trace samples omit raw comments, attributes, and malformed identifiers', () => {
  const name = 'autoidx_example_01234567';
  expect(summarizeIndexMetadata(name, 'raw inventory')).toBeNull();
  expect(
    summarizeIndexMetadata(name, JSON.stringify({ name: 'different_index' }))
  ).toBeNull();
  expect(
    summarizeIndexMetadata(
      name,
      JSON.stringify({
        name,
        deprecatedAt: 123,
        usageAtDeprecation: 3,
        payload: 'private',
      })
    )
  ).toEqual({ deprecatedAt: 123, usageAtDeprecation: 3 });
  const id = 'ab'.repeat(16);
  const ref = (traceId: string) => ({
    traceId,
    startedAtMs: 123,
    durationMs: 1024,
    spanCount: 1,
    errorCount: 0,
    rootName: 'private',
  });
  expect(summarizeTraceHits([ref(id), ref('invalid-id')], false)).toEqual({
    capped: false,
    traces: [{ id, startTimeUnixNano: '123000000', durationMs: 1024 }],
  });
  const many = summarizeTraceHits(
    Array.from({ length: 25 }, () => ref(id)),
    false
  );
  expect(many.traces).toHaveLength(20);
  expect(many.capped).toBe(true);
  expect(summarizeTraceHits([ref(id)], true).capped).toBe(true);
});

const hangId = '12'.repeat(16);

function saveHangArchive() {
  return archiveTraces(
    [
      otlpSpan({
        traceId: hangId,
        spanId: '01',
        name: 'sync.batch.flush',
        startMs: now - 120_000,
        endMs: now - 118_500,
      }),
      otlpSpan({
        traceId: '34'.repeat(16),
        spanId: '02',
        name: 'sync.batch.flush',
        startMs: now - 60_000,
        endMs: now - 59_900,
      }),
    ],
    now
  );
}

function planetScaleAnswer(url: URL): Response {
  if (url.pathname.endsWith('/extensions')) {
    return new Response('private upstream error', { status: 403 });
  }
  return Response.json([
    {
      name: 'shared_preload_libraries',
      value: 'pginsights',
      default_value: '',
      restart: true,
    },
    { name: 'other_parameter', value: 'private override' },
  ]);
}

function sampleMetrics() {
  return staticMetricSource([
    {
      kind: 'counter',
      name: 'sync.work.transport',
      attributes: { 'app.sync.stage': 'write', 'app.outcome': 'socket_ok' },
      temporality: 'delta',
      startMs: now - 60_000,
      atMs: now - 1_000,
      value: 12,
    },
    {
      kind: 'counter',
      name: 'room.usage.commands_handled',
      attributes: { 'app.room.module': 'chess-match' },
      temporality: 'delta',
      startMs: now - 60_000,
      atMs: now - 1_000,
      value: 30,
    },
  ]);
}

test('diagnostics read save hangs from the archive and isolate sanitized failures', async () => {
  const requests: string[] = [];
  const result = await collectProductionDiagnostics({
    traces: await saveHangArchive(),
    metrics: sampleMetrics(),
    env: {
      DIAGNOSTICS_PRODUCT_IDENTITY: identity,
      DIAGNOSTICS_WINDOW_END: end,
      PLANETSCALE_SERVICE_TOKEN_ID: 'test-token-id',
      PLANETSCALE_SERVICE_TOKEN: 'test-token-value',
    },
    now,
    signal: new AbortController().signal,
    fetch: async (input, init) => {
      const url = new URL(input);
      requests.push(url.pathname);
      expect(init.method).toBeUndefined();
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('authorization')).toBe(
        'test-token-id:test-token-value'
      );
      return planetScaleAnswer(url);
    },
  });
  const target = new URL(planetScaleTarget(identity)).pathname;
  expect(target).toBe(
    '/v1/organizations/account/databases/product-production/branches/main'
  );
  expect(requests.sort()).toEqual(
    [target.concat('/extensions'), target.concat('/parameters')].sort()
  );
  expect(result.ok).toBe(false);
  expect(result.text).toContain('HTTP 403');
  expect(result.text).toContain('shared_preload_libraries');
  expect(result.text).toContain('other_parameter');
  expect(result.text).toContain('Save-hang trace samples');
  expect(result.text).toContain('Slow-storage trace samples');
  expect(result.text).toContain('Sync transport and room usage (24h)');
  const transportSection =
    result.text.split('## Sync transport and room usage (24h)')[1] ?? '';
  expect(transportSection).toContain('"socketOk": 12');
  expect(transportSection).toContain('"module": "chess-match"');
  const saveHang = result.text.split('## Save-hang trace samples')[1] ?? '';
  expect(saveHang.split('## ')[0]).toContain(hangId);
  expect(saveHang.split('## ')[0]).not.toContain('34'.repeat(16));
  expect(result.text).not.toMatch(/private|token-value/);
  expect(() =>
    planetScaleTarget(identity.replace('account', 'account/../other'))
  ).toThrow();
});

test('trace sections fail on their own when the archive is not configured', async () => {
  const result = await collectProductionDiagnostics({
    env: { DIAGNOSTICS_WINDOW_END: end },
    traces: null,
    now,
    signal: new AbortController().signal,
    fetch: async () => new Response('', { status: 500 }),
  });
  expect(result.ok).toBe(false);
  expect(result.text).toContain(
    '## Save-hang trace samples\n\ncollection failed'
  );
  expect(result.text).toContain(
    '## Slow-storage trace samples\n\ncollection failed'
  );
  expect(result.text).toContain(
    '## Sync transport and room usage (24h)\n\ncollection failed'
  );
});
