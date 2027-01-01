import { afterEach, beforeAll, expect, test } from 'bun:test';
import { context, propagation, trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createBrowserTelemetry } from '@platform/observability-client/browser';
import { createHttpSpanExporter } from '@platform/observability-client/http-span-exporter';
import { TelemetryOutbox } from '@platform/observability-runtime-shared/telemetry-outbox';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { ATTR } from '@platform/observability-shared/attributes';
import { spansOfText } from '@platform/observability-shared/ndjson';
import { ReproducibleError } from '@platform/observability-shared/reproducible-error';
import {
  ALWAYS_SAMPLED_BROWSER_ROOTS,
  reportSolidBoundaryError,
} from '@product/app-env-client/browser-boundaries';

function resetTelemetry() {
  trace.disable();
  context.disable();
  propagation.disable();
}

beforeAll(resetTelemetry);
afterEach(resetTelemetry);

test('the existing browser root error keeps a replay diagnostic on its returned trace', async () => {
  const exporter = new InMemorySpanExporter();
  const runtime = createWorkerTelemetry({
    serviceName: 'browser-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter,
  });
  try {
    const value = { seed: 'race', tick: 1, input: 4 };
    const error = new ReproducibleError(
      'literal browser failure',
      {},
      { format: 'example.v1', value }
    );
    const id = reportSolidBoundaryError(error);
    await runtime.forceFlush();
    const failure = exporter
      .getFinishedSpans()
      .find((span) => span.name === 'client.error');
    expect(failure?.spanContext().traceId).toBe(id);
    expect(failure?.status.code).toBe(2);
    expect(
      JSON.parse(String(failure?.attributes[ATTR.APP_ERROR_REPRODUCTION]))
    ).toEqual(value);
    expect(failure?.events[0]?.attributes?.[ATTR.EXCEPTION_MESSAGE]).toBe(
      'literal browser failure'
    );
  } finally {
    await runtime.shutdown();
  }
});

test('each crash reference is exported even inside an unsampled browser interaction', async () => {
  const exporter = new InMemorySpanExporter();
  const runtime = createBrowserTelemetry({
    serviceName: 'browser-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    instrumentFetch: false,
    traceSampleRatio: 0,
    alwaysSampledRoots: ALWAYS_SAMPLED_BROWSER_ROOTS,
    exporter,
  });
  try {
    const parent = runtime.provider.getTracer('test').startSpan('ordinary');
    expect(parent.isRecording()).toBe(false);
    const ids = context.with(trace.setSpan(context.active(), parent), () => [
      reportSolidBoundaryError(
        new TypeError('Importing a module script failed.')
      ),
      reportSolidBoundaryError(new Error('Another failure')),
    ]);
    parent.end();
    await runtime.forceFlush();
    const spans = exporter.getFinishedSpans();
    expect(ids).toEqual(spans.map((span) => span.spanContext().traceId));
    expect(new Set(ids).size).toBe(2);
    expect(spans.map((span) => span.name)).toEqual([
      'client.error',
      'client.error',
    ]);
    for (const span of spans) {
      expect(span.attributes[ATTR.APP_ERROR_TRACE_ID]).toBe(
        span.spanContext().traceId
      );
    }
  } finally {
    await runtime.shutdown();
  }
});

test('an offline crash is retried with its original reference after reopening', async () => {
  const store = new ObjectStoreImplInMemory();
  const endpoints = {
    traces: 'https://app.test/api/observability/v1/traces',
    logs: 'https://app.test/api/observability/v1/logs',
  };
  const options = {
    ...createHarnessClock(),
    store,
    endpoints,
    createId: () => 'batch',
  };
  const original = new TelemetryOutbox({
    ...options,
    http: { fetch: async () => new Response(null, { status: 503 }) },
  });
  const runtime = createBrowserTelemetry({
    serviceName: 'browser-test',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    instrumentFetch: false,
    traceSampleRatio: 0,
    alwaysSampledRoots: ALWAYS_SAMPLED_BROWSER_ROOTS,
    exporter: createHttpSpanExporter({
      url: endpoints.traces,
      http: original.http,
    }),
  });
  let sent = '';
  const reopened = new TelemetryOutbox({
    ...options,
    http: {
      fetch: async (_input, init) => {
        sent = String(init?.body);
        return new Response(null);
      },
    },
  });
  try {
    const reference = reportSolidBoundaryError(new Error('offline crash'));
    await runtime.forceFlush();
    await expect(original.flush()).rejects.toThrow('rejected');
    expect(await store.listKeys()).toHaveLength(1);
    original.stop();
    await reopened.flush();
    const [crash] = spansOfText(sent);
    expect(crash?.traceId).toBe(reference);
    expect(crash?.name).toBe('client.error');
    expect(crash?.status).toBe('error');
    expect(await store.listKeys()).toHaveLength(0);
  } finally {
    original.stop();
    reopened.stop();
    await runtime.shutdown();
  }
});
