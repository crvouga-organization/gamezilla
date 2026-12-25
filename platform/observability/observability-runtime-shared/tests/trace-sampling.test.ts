import { expect, test } from 'bun:test';
import { ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-base';
import { MAX_HELD_SPANS } from '@platform/observability-runtime-shared/flush-span-processor';
import { createProviderConfig } from '@platform/observability-runtime-shared/provider-options';

function workerTracing() {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider(
    createProviderConfig(
      {
        serviceName: 'fixture',
        serviceVersion: '1',
        environment: 'test',
        buildSha: 'fixture',
        registerGlobal: false,
        exporter,
        traceSampleRatio: 0,
        keepFailedTraces: true,
        alwaysSampledRoots: ['scheduled.round'],
      },
      'flush'
    )
  );
  const tracer = provider.getTracer('fixture');
  return {
    tracer,
    exported: async () => {
      await provider.forceFlush();
      return exporter.getFinishedSpans().map((span) => span.name);
    },
  };
}

test('a healthy trace outside the sample is never exported', async () => {
  const { tracer, exported } = workerTracing();
  tracer.startSpan('worker.fetch').end();
  expect(await exported()).toEqual([]);
});

test('a failed trace outside the sample is exported with the steps that led to it', async () => {
  const { tracer, exported } = workerTracing();
  tracer.startSpan('healthy').end();
  const root = tracer.startSpan('worker.fetch');
  tracer.startSpan('db.open', {}, trace.setSpan(ROOT_CONTEXT, root)).end();
  root.setStatus({ code: SpanStatusCode.ERROR });
  root.end();
  expect(await exported()).toEqual(['db.open', 'worker.fetch']);
  expect(await exported()).toEqual(['db.open', 'worker.fetch']);
});

test('a named root and a caller that asks for its trace are always exported', async () => {
  const { tracer, exported } = workerTracing();
  tracer.startSpan('scheduled.round').end();
  tracer
    .startSpan(
      'worker.fetch',
      {},
      trace.setSpanContext(ROOT_CONTEXT, {
        traceId: '1'.repeat(32),
        spanId: '2'.repeat(16),
        traceFlags: 1,
        isRemote: true,
      })
    )
    .end();
  expect(await exported()).toEqual(['scheduled.round', 'worker.fetch']);
});

test('spans held for a possible failure stay bounded', async () => {
  const { tracer, exported } = workerTracing();
  const failed = tracer.startSpan('oldest');
  failed.setStatus({ code: SpanStatusCode.ERROR });
  failed.end();
  for (let i = 0; i < MAX_HELD_SPANS; i++) tracer.startSpan('healthy').end();
  expect(await exported()).toEqual([]);
});
