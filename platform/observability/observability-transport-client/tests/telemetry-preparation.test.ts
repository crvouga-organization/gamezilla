import { expect, test } from 'bun:test';
import {
  createTraceState,
  ROOT_CONTEXT,
  trace,
  ValueType,
} from '@opentelemetry/api';
import {
  JsonLogsSerializer,
  JsonMetricsSerializer,
  JsonTraceSerializer,
} from '@opentelemetry/otlp-transformer';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { ReadableLogRecord } from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  DataPointType,
  type ResourceMetrics,
} from '@opentelemetry/sdk-metrics';
import {
  InMemorySpanExporter,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import { installActorHost } from '@platform/actor-shared/actor';
import { controlledActorHost } from '@platform/actor-shared/actor-harness';
import { browserActorHost } from '@platform/browser-client/actor-transport';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import { createBrowserTelemetry } from '@platform/observability-client/browser';
import { createHttpSpanExporter } from '@platform/observability-client/http-span-exporter';
import { AcknowledgedLogExporter } from '@platform/observability-runtime-shared/acknowledged-log-exporter';
import { acknowledgedMetricExporter } from '@platform/observability-runtime-shared/acknowledged-metric-exporter';
import { GuardedLogExporter } from '@platform/observability-runtime-shared/guarded-log-exporter';
import { ATTR } from '@platform/observability-shared/attributes';
import entry from '@platform/observability-transport-client/telemetry-batch.actor';
import { browserTelemetryPreparation } from '@platform/observability-transport-client/telemetry-preparation';

const context = {
  spanId: 'a'.repeat(16),
  traceId: 'b'.repeat(32),
  traceFlags: 1,
  isRemote: true,
  traceState: createTraceState('test=1,example=2'),
};
const count = 64;
const resource = resourceFromAttributes(
  { 'service.name': 'fixture' },
  { schemaUrl: 'https://schema.test/1' }
);

function installTelemetryWorker(timers: Timers) {
  const host = browserActorHost(
    new URL('./telemetry-worker.ts', import.meta.url).href,
    new Set(['telemetry-batch']),
    timers
  );
  const remove = installActorHost(host);
  return () => {
    remove();
    host.dispose();
  };
}

async function sampledSpans() {
  const exporter = new InMemorySpanExporter();
  const runtime = createBrowserTelemetry({
    exporter,
    serviceName: 'fixture',
    serviceVersion: '1',
    buildSha: 'abc',
    environment: 'test',
    registerGlobal: false,
    instrumentFetch: false,
  });
  const tracer = runtime.provider.getTracer('batch');
  for (let i = 0; i < count; i++) {
    const span = tracer.startSpan(
      'request',
      { links: [{ context, attributes: { password: 'private-link' } }] },
      trace.setSpanContext(ROOT_CONTEXT, context)
    );
    span.setAttribute('password', 'private-attribute');
    span.addEvent('exception', {
      [ATTR.EXCEPTION_MESSAGE]: 'Bearer private-token',
    });
    span.end();
  }
  await runtime.forceFlush();
  const result = [...exporter.getFinishedSpans()];
  await runtime.shutdown();
  return result;
}

function logRecords(): ReadableLogRecord[] {
  const instrumentationScope = { name: 'logs' };
  return Array.from({ length: count }, (_, index) => ({
    resource,
    instrumentationScope,
    hrTime: [1, 23],
    hrTimeObserved: [1, 45],
    attributes: { [ATTR.APP_LOG_MESSAGE]: 'diagnostic' },
    body: String(index),
    droppedAttributesCount: 0,
    spanContext: context,
  }));
}

function metricPoints(): ResourceMetrics {
  return {
    resource,
    scopeMetrics: [
      {
        scope: { name: 'metrics' },
        metrics: [
          {
            descriptor: {
              name: 'fixture',
              unit: '1',
              description: '',
              valueType: ValueType.INT,
            },
            dataPointType: DataPointType.SUM,
            aggregationTemporality: AggregationTemporality.CUMULATIVE,
            isMonotonic: true,
            dataPoints: Array.from({ length: count }, (_, value) => ({
              attributes: {},
              startTime: [1, 0],
              endTime: [2, 0],
              value,
            })),
          },
        ],
      },
    ],
  };
}

test('a dedicated actor encodes all three browser signals byte for byte after redaction', async () => {
  const { timers, clock } = createHarnessClock();
  const page = createInMemoryPage();
  const remove = installTelemetryWorker(timers);
  const prepare = browserTelemetryPreparation(page.page, timers);
  const { signal } = new AbortController();
  try {
    const spans = await sampledSpans();
    const logs = logRecords();
    const metrics = metricPoints();
    const traces = await prepare.traces(spans, signal);
    expect(traces).toEqual(
      JsonTraceSerializer.serializeRequest(spans)?.slice().buffer ?? null
    );
    expect(new TextDecoder().decode(traces ?? undefined)).not.toContain(
      'private-'
    );
    expect(await prepare.logs(logs, signal)).toEqual(
      JsonLogsSerializer.serializeRequest(logs)?.slice().buffer ?? null
    );
    expect(await prepare.metrics(metrics, signal)).toEqual(
      JsonMetricsSerializer.serializeRequest(metrics)?.slice().buffer ?? null
    );
    clock.advance(30_000);
    expect(clock.pendingOneShotCount()).toBe(0);
  } finally {
    prepare.dispose();
    remove();
  }
});

function exportSpans(
  exporter: ReturnType<typeof createHttpSpanExporter>,
  spans: ReadableSpan[]
) {
  return new Promise<number>((resolve) =>
    exporter.export(spans, (result) => resolve(result.code))
  );
}

test.each(['hide', 'leave', 'timeout', 'shutdown'])(
  'pending serialization on %s cannot duplicate a post',
  async (reason) => {
    const { timers, clock } = createHarnessClock();
    const page = createInMemoryPage();
    const remove = installActorHost(
      controlledActorHost(new Map([['telemetry-batch', entry]]), timers, 2000)
    );
    const prepare = browserTelemetryPreparation(page.page, timers);
    const bodies: unknown[] = [];
    const exporter = createHttpSpanExporter({
      url: 'https://app.test/traces',
      http: {
        prepare: prepare.traces,
        async fetch(_url, init) {
          bodies.push(init?.body);
          expect(new Headers(init?.headers).has('content-encoding')).toBe(
            false
          );
          return new Response(null);
        },
      },
    });
    try {
      const spans = await sampledSpans();
      const pending = exportSpans(exporter, spans);
      expect(bodies).toHaveLength(0);
      if (reason === 'hide') page.setHidden(true);
      if (reason === 'leave') page.leave(true);
      if (reason === 'timeout') clock.advance(1000);
      if (reason === 'shutdown') await exporter.shutdown();
      expect(await pending).toBe(reason === 'shutdown' ? 1 : 0);
      clock.advance(5000);
      expect(bodies).toEqual(
        reason === 'shutdown'
          ? []
          : [
              JsonTraceSerializer.serializeRequest(spans)?.slice().buffer ??
                null,
            ]
      );
      if (reason === 'hide' || reason === 'leave') {
        expect(prepare.traces(spans, new AbortController().signal)).toBeNull();
        page.setHidden(false);
        page.comeBack(true);
        const next = prepare.traces(spans, new AbortController().signal);
        expect(next).not.toBeNull();
        prepare.dispose();
        await next;
      }
    } finally {
      prepare.dispose();
      remove();
      await exporter.shutdown();
    }
  }
);

function collectingExporters(
  timers: Timers,
  prepare: ReturnType<typeof browserTelemetryPreparation>
) {
  const captured: string[] = [];
  const posted: string[] = [];
  const logExporter = new GuardedLogExporter(
    new AcknowledgedLogExporter(
      'https://app.test/logs',
      {},
      {
        prepare(records, signal) {
          captured.push(JSON.stringify(records));
          return prepare.logs(records, signal);
        },
        async fetch(_input, init) {
          posted.push(await new Response(init?.body).text());
          return Response.json({ partialSuccess: { rejectedLogRecords: 1 } });
        },
      },
      timers
    ),
    []
  );
  const metricExporter = acknowledgedMetricExporter(
    'https://app.test/metrics',
    {
      prepare: prepare.metrics,
      async fetch(_input, init) {
        posted.push(await new Response(init?.body).text());
        return Response.json({});
      },
    },
    timers
  );
  return { captured, posted, logExporter, metricExporter };
}

test('browser exporters guard records before preparation and keep HTTP acknowledgement handling', async () => {
  const { timers } = createHarnessClock();
  const prepare = browserTelemetryPreparation(
    createInMemoryPage().page,
    timers
  );
  const remove = installTelemetryWorker(timers);
  const { captured, posted, logExporter, metricExporter } = collectingExporters(
    timers,
    prepare
  );
  try {
    const records = logRecords().map((record) => ({
      ...record,
      body: 'private-body',
      attributes: {
        password: 'private-password',
        [ATTR.APP_LOG_MESSAGE]: 'Bearer private-value',
      },
    }));
    const logs = await new Promise<number>((resolve) =>
      logExporter.export(records, (result) => resolve(result.code))
    );
    expect(logs).toBe(1);
    expect(captured).toHaveLength(1);
    expect(captured[0]).not.toContain('private-');
    expect(posted[0]).toContain('Bearer [redacted]');
    expect(posted[0]).not.toContain('private-');
    const metrics = await new Promise<number>((resolve) =>
      metricExporter.export(metricPoints(), (result) => resolve(result.code))
    );
    expect(metrics).toBe(0);
    expect(posted).toHaveLength(2);
    expect(posted[1]).toContain('resourceMetrics');
  } finally {
    prepare.dispose();
    remove();
    await logExporter.shutdown();
    await metricExporter.shutdown();
  }
});

test('small batches, unavailable hosts and excess work skip remote preparation', async () => {
  const { timers } = createHarnessClock();
  const prepare = browserTelemetryPreparation(
    createInMemoryPage().page,
    timers
  );
  const records = logRecords();
  const { signal } = new AbortController();
  expect(prepare.logs(records, signal)).toBeNull();
  const remove = installActorHost(
    controlledActorHost(new Map([['telemetry-batch', entry]]), timers, 2000)
  );
  try {
    expect(prepare.logs(records.slice(0, 1), signal)).toBeNull();
    const pending = Array.from({ length: 8 }, () =>
      prepare.logs(records, signal)
    );
    expect(pending.every(Boolean)).toBe(true);
    expect(prepare.logs(records, signal)).toBeNull();
    prepare.dispose();
    expect(await Promise.all(pending)).toEqual(Array(8).fill(null));
  } finally {
    prepare.dispose();
    remove();
  }
});
