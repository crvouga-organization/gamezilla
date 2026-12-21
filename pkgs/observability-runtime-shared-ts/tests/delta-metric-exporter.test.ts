import { expect, test } from 'bun:test';
import {
  AggregationTemporality,
  InstrumentType,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { createDeltaJsonMetricExporter } from '@pkgs/observability-runtime-shared-ts/worker-exporters';

test('delta JSON metric exporter requests delta temporality and serializes OTLP JSON histograms', async () => {
  const sent: string[] = [];
  const exporter = createDeltaJsonMetricExporter(
    (body) =>
      new Promise((resolve) => {
        sent.push(new TextDecoder().decode(body));
        resolve(new Response(null, { status: 204 }));
      })
  );
  expect(exporter.selectAggregationTemporality?.(InstrumentType.COUNTER)).toBe(
    AggregationTemporality.DELTA
  );
  expect(
    exporter.selectAggregationTemporality?.(InstrumentType.HISTOGRAM)
  ).toBe(AggregationTemporality.DELTA);

  const reader = new PeriodicExportingMetricReader({
    exporter,
    exportIntervalMillis: 60_000,
  });
  const provider = new MeterProvider({ readers: [reader] });
  const hist = provider
    .getMeter('test-meter')
    .createHistogram('http.server.request.duration');
  hist.record(0.25, { 'app.http.route_group': 'sync' });
  await provider.forceFlush();
  await provider.shutdown();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('"aggregationTemporality":1');
  expect(sent[0]).toContain('"http.server.request.duration"');
});
