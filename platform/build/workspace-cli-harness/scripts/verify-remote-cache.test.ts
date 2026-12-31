import { expect, test } from 'bun:test';
import { retryRateLimited } from './verify-remote-cache';

test('a cache retry releases the throttled stream before waiting and leaves the final response readable', async () => {
  let attempts = 0;
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const res = await retryRateLimited(
    async () =>
      ++attempts === 1
        ? new Response(stream, { status: 429 })
        : new Response('last', { status: 429 }),
    async () => {
      expect(cancelled).toBe(true);
    },
    2
  );
  expect(attempts).toBe(2);
  expect(await res.text()).toBe('last');
});
