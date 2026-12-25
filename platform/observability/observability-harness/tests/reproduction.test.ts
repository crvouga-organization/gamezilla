import { afterEach, expect, test } from 'bun:test';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { logs } from '@opentelemetry/api-logs';
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { ATTR } from '@platform/observability-shared/attributes';
import { recordStructuredLog } from '@platform/observability-shared/log';
import { ReproducibleError } from '@platform/observability-shared/reproducible-error';
import { withSpan } from '@platform/observability-shared/span';

afterEach(() => {
  trace.disable();
  context.disable();
  propagation.disable();
  metrics.disable();
  logs.disable();
});

test('root traces keep complete replay bytes beyond the independent log signal budget', async () => {
  const spans = new InMemorySpanExporter();
  const logExporter = new InMemoryLogRecordExporter();
  const runtime = createWorkerTelemetry({
    serviceName: 'example',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: spans,
    logExporter,
  });
  const value = { seed: 'race', state: { positions: '🦦'.repeat(300) } };
  const error = new ReproducibleError(
    'literal failure',
    {},
    { format: 'example.v1', value }
  );
  try {
    await expect(
      withSpan('example.run', () => {
        throw error;
      })
    ).rejects.toBe(error);
    recordStructuredLog({
      severity: 'error',
      message: 'example stopped',
      loggerName: 'example',
      context: { error },
    });
    await runtime.forceFlush();
    expect(spans.getFinishedSpans()).toHaveLength(2);
    for (const name of ['example.run', 'runtime.error']) {
      const span = spans
        .getFinishedSpans()
        .find((entry) => entry.name === name);
      expect(span?.status.code).toBe(2);
      expect(
        JSON.parse(String(span?.attributes[ATTR.APP_ERROR_REPRODUCTION]))
      ).toEqual(value);
      expect(span?.events[0]?.attributes?.[ATTR.EXCEPTION_MESSAGE]).toBe(
        'literal failure'
      );
    }
    expect(logExporter.getFinishedLogRecords()).toHaveLength(1);
    expect(
      logExporter.getFinishedLogRecords()[0]?.attributes[
        ATTR.APP_ERROR_REPRODUCTION
      ]
    ).toBeUndefined();
    expect(
      logExporter.getFinishedLogRecords()[0]?.attributes[ATTR.EXCEPTION_MESSAGE]
    ).toBe('literal failure');
  } finally {
    await runtime.shutdown();
  }
});

test('a structured error reads and redacts the diagnostic once across its trace and log', async () => {
  const spans = new InMemorySpanExporter();
  const logs = new InMemoryLogRecordExporter();
  const runtime = createWorkerTelemetry({
    serviceName: 'example',
    serviceVersion: '1',
    environment: 'test',
    buildSha: 'abc',
    exporter: spans,
    logExporter: logs,
  });
  let reads = 0;
  const error = new Error('failed');
  Object.defineProperty(error, 'stack', {
    get: () => {
      reads++;
      return 'Bearer private-token';
    },
  });
  try {
    await withSpan('example.run', async () => {
      recordStructuredLog({
        severity: 'error',
        message: 'stopped',
        loggerName: 'example',
        context: { error },
      });
    });
    await runtime.forceFlush();
    expect(reads).toBe(1);
    expect(
      logs.getFinishedLogRecords()[0]?.attributes[ATTR.EXCEPTION_STACKTRACE]
    ).toBe('Bearer [redacted]');
    expect(
      spans.getFinishedSpans().find((span) => span.name === 'runtime.error')
        ?.attributes[ATTR.EXCEPTION_STACKTRACE]
    ).toBe('Bearer [redacted]');
    expect(
      spans.getFinishedSpans().find((span) => span.name === 'example.run')
        ?.events[0]?.attributes?.[ATTR.EXCEPTION_STACKTRACE]
    ).toBe('Bearer [redacted]');
  } finally {
    await runtime.shutdown();
  }
});
