import { expect, test } from 'bun:test';
import { fetchWithRetry } from '@platform/async-shared/fetch-with-retry';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

test('retries release abandoned bodies and keep the last response readable', async () => {
  const { timers } = createHarnessClock();
  const disposed: number[] = [];
  let calls = 0;
  const result = await fetchWithRetry('https://example.test', undefined, {
    attempts: 3,
    timers: { ...timers, setTimeout: (fn) => fn() },
    fetch: async () => {
      const index = ++calls;
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          disposed.push(index);
        },
      });
      return new Response(stream, { status: 503 });
    },
  });
  expect(disposed).toEqual([1, 2]);
  expect(result.bodyUsed).toBe(false);
  await result.body?.cancel();
  expect(disposed).toEqual([1, 2, 3]);
});

test('a failing response policy releases the body even on the last attempt', async () => {
  const { timers } = createHarnessClock();
  const response = new Response('not accepted');
  const rejected = fetchWithRetry('https://example.test', undefined, {
    attempts: 1,
    timers,
    fetch: async () => response,
    shouldRetry: () => {
      throw new Error('response policy failed');
    },
  });
  await expect(rejected).rejects.toThrow('response policy failed');
  expect(response.bodyUsed).toBe(true);
});

test('cancellation failures do not replace a later fetch error', async () => {
  const { timers } = createHarnessClock();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      cancel() {
        throw new Error('failed to release');
      },
    }),
    { status: 503 }
  );
  const failure = new Error('server failed');
  let calls = 0;
  const rejected = fetchWithRetry('https://example.test', undefined, {
    attempts: 2,
    timers: { ...timers, setTimeout: (fn) => fn() },
    fetch: async () => {
      if (++calls === 1) return response;
      throw failure;
    },
  });
  await expect(rejected).rejects.toBe(failure);
  expect(calls).toBe(2);
});
