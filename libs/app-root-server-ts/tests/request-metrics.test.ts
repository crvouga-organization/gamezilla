import { afterEach, expect, test } from 'bun:test';
import { createRequestTelemetryMiddleware } from '@libs/app-root-server-ts/request-telemetry';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
} from '@opentelemetry/sdk-metrics';
import {
  AlwaysOffSampler,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-base';
import { createWorkerTelemetry } from '@pkgs/observability-root-server-ts/worker-worker';
import { Hono } from 'hono';

afterEach(() => {
  metrics.disable();
  trace.disable();
  propagation.disable();
  context.disable();
});

test('request counts and durations include failures and unsampled requests', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const spans = new InMemorySpanExporter();
  const runtime = createWorkerTelemetry({
    serviceName: 'request-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: spans,
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  let now = 1000;
  const app = new Hono()
    .use(
      '*',
      createRequestTelemetryMiddleware(() => now)
    )
    .get('/ok', (c) => {
      now += 250;
      return c.json({ ok: true });
    })
    .get('/failure', (c) => {
      now += 500;
      return c.json({ error: true }, 503);
    });
  expect((await app.request('/ok')).status).toBe(200);
  expect((await app.request('/failure')).status).toBe(503);
  await runtime.forceFlush();
  expect(spans.getFinishedSpans()).toHaveLength(0);
  const data = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  const counts = data.find((m) => m.descriptor.name === 'http.server.requests');
  expect(counts?.dataPoints.map((p) => p.value)).toEqual([1, 1]);
  expect(
    counts?.dataPoints.map((p) => p.attributes['app.http.status_class'])
  ).toEqual(['2xx', '5xx']);
  const durations = data.find(
    (m) => m.descriptor.name === 'http.server.request.duration'
  );
  expect(durations?.dataPoints.map((p) => p.value)).toMatchObject([
    { sum: 0.25, count: 1 },
    { sum: 0.5, count: 1 },
  ]);
  await runtime.shutdown();
});

// regression: http-metrics-machine-traffic-unseparated
test('requests are counted by the route group that answered, with machine traffic apart', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'request-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  const app = new Hono()
    .use(
      '*',
      createRequestTelemetryMiddleware(() => 0)
    )
    .post('/api/mutations', (c) => c.json({ ok: true }))
    .post('/api/synthetic-population-worker/claim', (c) => c.json({ ok: true }))
    .get('/api/tts/audio/:name', (c) => c.json({ ok: true }))
    .get('/api/something-new/:id', (c) => c.json({ ok: true }));
  for (const [method, path] of [
    ['POST', '/api/mutations'],
    ['POST', '/api/mutations'],
    ['POST', '/api/synthetic-population-worker/claim'],
    ['GET', '/api/tts/audio/abc'],
    ['GET', '/api/something-new/7'],
    ['GET', '/api/nothing-here'],
  ] as const) {
    await app.request(path, {
      method,
      headers: { 'user-agent': PERSONS_CHROME },
    });
  }
  await runtime.forceFlush();
  const data = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  const counts = data.find((m) => m.descriptor.name === 'http.server.requests');
  const byGroup = Object.fromEntries(
    (counts?.dataPoints ?? []).map((p) => [
      `${String(p.attributes['app.http.route_group'])} ${String(p.attributes['app.http.status_class'])}`,
      p.value,
    ])
  );
  expect(byGroup).toEqual({
    'sync 2xx': 2,
    'machine 2xx': 1,
    'media 2xx': 1,
    'app 2xx': 1,
    'app 4xx': 1,
  });
  await runtime.shutdown();
});

const HEADLESS_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36';
const PERSONS_CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

// regression: automated-browser-requests-counted-as-peoples
test('requests an automated browser makes are counted as a machine’s', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'request-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  const app = new Hono()
    .use(
      '*',
      createRequestTelemetryMiddleware(() => 0)
    )
    .post('/api/query', (c) => c.json({ ok: true }));
  for (const userAgent of [HEADLESS_CHROME, HEADLESS_CHROME, PERSONS_CHROME]) {
    await app.request('/api/query', {
      method: 'POST',
      headers: { 'user-agent': userAgent },
    });
  }
  await runtime.forceFlush();
  const data = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  const counts = data.find((m) => m.descriptor.name === 'http.server.requests');
  expect(
    Object.fromEntries(
      (counts?.dataPoints ?? []).map((p) => [
        String(p.attributes['app.http.route_group']),
        p.value,
      ])
    )
  ).toEqual({ machine: 2, sync: 1 });
  await runtime.shutdown();
});

// regression: team-checks-counted-as-people-signing-in
test('the broker probe and scripted checks are counted as a machine’s', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'request-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  const app = new Hono()
    .use(
      '*',
      createRequestTelemetryMiddleware(() => 0)
    )
    .get('/api/pubsub/health', (c) => c.body(null, 204))
    .post('/api/identity/refresh', (c) => c.json({ ok: true }));
  await app.request('/api/pubsub/health', {
    headers: { 'user-agent': 'synthetic-monitoring-agent/v0.40.0' },
  });
  for (const userAgent of ['Bun/1.4.3', PERSONS_CHROME]) {
    await app.request('/api/identity/refresh', {
      method: 'POST',
      headers: { 'user-agent': userAgent },
    });
  }
  await runtime.forceFlush();
  const data = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  const counts = data.find((m) => m.descriptor.name === 'http.server.requests');
  expect(
    Object.fromEntries(
      (counts?.dataPoints ?? []).map((p) => [
        `${String(p.attributes['http.request.method'])} ${String(p.attributes['app.http.route_group'])}`,
        p.value,
      ])
    )
  ).toEqual({ 'GET machine': 1, 'POST machine': 1, 'POST session': 1 });
  await runtime.shutdown();
});

// regression: scripted-live-update-sockets-counted-as-people-signing-in
test('a Bun script’s live-update socket, which names no client, is counted as a machine’s', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'request-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  const app = new Hono()
    .use(
      '*',
      createRequestTelemetryMiddleware(() => 0)
    )
    .get('/api/pubsub', (c) => c.json({ error: 'upgrade_refused' }, 401));
  const socketUpgrade = { upgrade: 'websocket', connection: 'Upgrade' };
  await app.request('/api/pubsub', { headers: socketUpgrade });
  await app.request('/api/pubsub', {
    headers: { ...socketUpgrade, 'user-agent': PERSONS_CHROME },
  });
  await runtime.forceFlush();
  const data = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  const counts = data.find((m) => m.descriptor.name === 'http.server.requests');
  expect(
    Object.fromEntries(
      (counts?.dataPoints ?? []).map((p) => [
        String(p.attributes['app.http.route_group']),
        p.value,
      ])
    )
  ).toEqual({ machine: 1, session: 1 });
  await runtime.shutdown();
});
