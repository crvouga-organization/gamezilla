import { expect, test } from 'bun:test';
import {
  appTraceIsReadable,
  readDatabaseOpenMs,
  requestAppTrace,
  requestDatabaseTrace,
} from '@product/infra-observability-server/app-trace-probe';
import { serviceName } from '@product/product-identity-shared/technical-names';
import type { HttpClient } from '@platform/http-client-shared/types';
import {
  type ArchivedSpan,
  archiveSpans,
  attribute,
  memoryStore,
} from './memory-archive';

const probe = {
  traceId: '11111111111111111111111111111111',
  spanId: '2222222222222222',
};
const NOW = 1_700_000_000_000;

function span(
  name: string,
  startMs: number,
  endMs: number,
  attributes: ArchivedSpan['attributes'] = []
): ArchivedSpan {
  return {
    traceId: probe.traceId,
    spanId: `${name.length}${String(startMs)}`.padEnd(16, '0'),
    name,
    atMs: NOW - 10_000 + startMs,
    durationMs: endMs - startMs,
    attributes,
  };
}

async function archived(spans: readonly ArchivedSpan[]) {
  const store = memoryStore();
  await archiveSpans(store, {
    environment: 'prd',
    resource: [attribute('service.name', serviceName('server'))],
    spans,
    atMs: NOW - 5_000,
    id: 'probe',
  });
  return { probe, archive: { store, environment: 'prd' }, nowMs: NOW };
}

// regression: observability-health-only-checks-empty-batches
test('an empty trail or a failed request cannot pass the app trail check', async () => {
  expect(await appTraceIsReadable(await archived([]))).toBe(false);
  expect(
    await appTraceIsReadable(
      await archived([
        span('worker.fetch', 0, 1, [
          attribute('http.response.status_code', 500),
        ]),
      ])
    )
  ).toBe(false);
});

test('the app request and the archived server span use the same investigation id', async () => {
  const http: HttpClient = {
    fetch: async (_input, init) => {
      expect(new Headers(init?.headers).get('traceparent')).toBe(
        `00-${probe.traceId}-${probe.spanId}-01`
      );
      return Response.json({ status: 'ok' });
    },
  };
  expect(await requestAppTrace(http, 'https://app.example', probe)).toBe(true);
  expect(
    await appTraceIsReadable(
      await archived([
        span('worker.fetch', 0, 1, [
          attribute('http.response.status_code', 200),
        ]),
      ])
    )
  ).toBe(true);
});

test('the database request carries the investigation id to a route that opens the database', async () => {
  const seen: { url: string; traceparent: string | null } = {
    url: '',
    traceparent: null,
  };
  const http: HttpClient = {
    fetch: async (input, init) => {
      seen.url = String(input);
      seen.traceparent = new Headers(init?.headers).get('traceparent');
      return Response.json({ status: 'pass' });
    },
  };
  expect(await requestDatabaseTrace(http, 'https://app.example/', probe)).toBe(
    true
  );
  expect(seen.url).toBe('https://app.example/api/health/ready');
  expect(seen.traceparent).toBe(`00-${probe.traceId}-${probe.spanId}-01`);
  const failing: HttpClient = {
    fetch: async () => new Response('down', { status: 503 }),
  };
  expect(
    await requestDatabaseTrace(failing, 'https://app.example', probe)
  ).toBe(false);
});

test("the time to reach the database is the connection span of the request's own trace", async () => {
  const read = await archived([
    span('worker.fetch', 0, 100),
    span('db.open', 0, 40),
    span('http.server.request', 0, 90),
  ]);
  expect(Math.round((await readDatabaseOpenMs(read)) ?? -1)).toBe(40);
});

test('a trace without the connection span, or an empty archive, has no time to reach the database', async () => {
  expect(
    await readDatabaseOpenMs(await archived([span('worker.fetch', 0, 100)]))
  ).toBeNull();
  expect(await readDatabaseOpenMs(await archived([]))).toBeNull();
});
