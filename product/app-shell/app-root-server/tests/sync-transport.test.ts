import { afterEach, expect, test } from 'bun:test';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
} from '@opentelemetry/sdk-metrics';
import {
  AlwaysOffSampler,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-base';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import { createMuxWorld, makeMutation } from './mux-end-to-end.fixture';

afterEach(() => {
  metrics.disable();
  trace.disable();
  propagation.disable();
  context.disable();
});

function metricPoints(exporter: InMemoryMetricExporter, name: string) {
  return (
    exporter
      .getMetrics()
      .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics))
      .find((metric) => metric.descriptor.name === name)?.dataPoints ?? []
  );
}

test('sync transport counts socket replies, HTTP fallback and direct HTTP separately with tracing off', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'sync-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    sampler: new AlwaysOffSampler(),
    metricExporter: exporter,
  });
  let nowMs = 1_000;
  const stop = installSyncPerformance(() => nowMs, {
    cohort: () => 'foreground',
  });
  try {
    await using w = await createMuxWorld();
    await w.waitConnected();
    const read = () =>
      w.client.postQueries([{ name: 'listNotes', params: {} }]);
    await w.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000001', 1, 'first'),
    ]);
    await read();
    nowMs += 65_000;
    w.hubTokens.clear();
    await read();
    await read();
    expect(w.httpCalls).toHaveLength(0);
    await w.client.postQueries([
      { name: 'listNotes', params: { pad: 'x'.repeat(33_000) } },
    ]);
    w.pubsub.close();
    await read();
    expect(w.httpCalls).toHaveLength(2);
    expect(await w.countNotes()).toBe(1);
    await runtime.forceFlush();
    expect(
      metricPoints(exporter, 'sync.work.transport').map(
        ({ attributes, value }) => [
          attributes['app.sync.stage'],
          attributes['app.outcome'],
          value,
        ]
      )
    ).toEqual([
      ['write', 'socket_ok', 1],
      ['read', 'socket_ok', 3],
      ['read', 'fallback', 1],
      ['read', 'http', 1],
    ]);
    expect(
      metricPoints(exporter, 'sync.transport.cause').map(
        ({ attributes, value }) => [
          attributes['app.sync.stage'],
          attributes['app.sync.cause'],
          attributes['app.sync.session'],
          value,
        ]
      )
    ).toEqual([
      ['write', 'socket_ok', 'interactive_under_60s', 1],
      ['read', 'socket_ok', 'interactive_under_60s', 1],
      ['read', 'socket_ok', 'interactive_over_60s', 2],
      ['read', 'fallback_too_large', 'interactive_over_60s', 1],
      ['read', 'http_reconnecting', 'interactive_over_60s', 1],
    ]);
  } finally {
    stop();
    await runtime.shutdown();
  }
});
