// @io-wall-ok network timers

import { afterEach, expect, test } from 'bun:test';
import { context, propagation, trace } from '@opentelemetry/api';
import {
  AlwaysOffSampler,
  AlwaysOnSampler,
  InMemorySpanExporter,
  type Sampler,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { installFetchTracing } from '@platform/observability-client/fetch-tracing';

const ADDRESS = 'https://api.example/api/query';
const SPAN_END_WAIT_MS = 350;
const realFetch = globalThis.fetch;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  globalThis.fetch = realFetch;
  trace.disable();
  context.disable();
  propagation.disable();
});

function tracing(sampler: Sampler) {
  const seen: { copies: number; traceparents: string[] } = {
    copies: 0,
    traceparents: [],
  };
  const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Request(input, init).headers;
    seen.traceparents.push(headers.get('traceparent') ?? 'none');
    const response = new Response('body');
    Object.defineProperty(response, 'url', { value: ADDRESS });
    const clone = response.clone.bind(response);
    response.clone = () => {
      seen.copies++;
      return clone();
    };
    return response;
  };
  globalThis.fetch = Object.assign(answer, { preconnect: () => undefined });
  const exporter = new InMemorySpanExporter();
  const provider = new WebTracerProvider({
    sampler,
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  provider.register();
  const stop = installFetchTracing({
    slot: {
      current: () => globalThis.fetch,
      replace: (next) => {
        globalThis.fetch = Object.assign(next, globalThis.fetch);
      },
    },
    provider,
    propagateTraceHeaderCorsUrls: [/^https:\/\/api\.example/],
  });
  cleanups.push(stop);
  return { exporter, seen, stop };
}

test('an unsampled request sends its trace headers without copying the body', async () => {
  const { exporter, seen } = tracing(new AlwaysOffSampler());
  const response = await fetch(ADDRESS, {
    method: 'POST',
    headers: { 'x-sync-protocol': '2' },
  });
  await fetch(new Request(ADDRESS));
  expect(await response.text()).toBe('body');
  expect(seen.traceparents).toHaveLength(2);
  for (const sent of seen.traceparents)
    expect(sent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-00$/);
  expect(seen).toMatchObject({ copies: 0 });
  expect(exporter.getFinishedSpans()).toEqual([]);
});

test('a sampled request is recorded in full, as one span that its header names', async () => {
  const { exporter, seen } = tracing(new AlwaysOnSampler());
  await fetch(ADDRESS, { method: 'POST' });
  await Bun.sleep(SPAN_END_WAIT_MS);
  const [span, ...others] = exporter.getFinishedSpans();
  expect(others).toEqual([]);
  expect(span?.name).toBe('POST');
  expect(span?.attributes).toMatchObject({
    'http.request.method': 'POST',
    'url.full': ADDRESS,
    'http.response.status_code': 200,
  });
  const ids = span?.spanContext();
  expect(seen.traceparents).toEqual([`00-${ids?.traceId}-${ids?.spanId}-01`]);
  expect(seen).toMatchObject({ copies: 1 });
});

test('trace headers stay away from addresses that were not allowed', async () => {
  const { seen } = tracing(new AlwaysOffSampler());
  await fetch('https://elsewhere.example/file');
  expect(seen.traceparents).toEqual(['none']);
});

test('stopping leaves requests untraced', async () => {
  const { seen, stop } = tracing(new AlwaysOnSampler());
  stop();
  await fetch(ADDRESS);
  expect(seen).toMatchObject({ copies: 0, traceparents: ['none'] });
});
