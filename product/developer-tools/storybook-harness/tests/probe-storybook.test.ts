import { expect, test } from 'bun:test';
import { probeStorybook } from '../scripts/probe-storybook';

test('readiness checks release both successful and rejected response bodies', async () => {
  const calls: string[] = [];
  const cancelled: number[] = [];
  for (const status of [200, 503]) {
    const result = await probeStorybook(
      'http://localhost/index.json',
      1000,
      (url, init) => {
        calls.push(url);
        expect(init.signal).toBeInstanceOf(AbortSignal);
        return Promise.resolve(
          new Response(
            new ReadableStream({
              cancel() {
                cancelled.push(status);
              },
            }),
            { status }
          )
        );
      }
    );
    expect(result).toBe(status === 200 ? true : 'HTTP 503');
  }
  expect(calls).toEqual([
    'http://localhost/index.json',
    'http://localhost/index.json',
  ]);
  expect(cancelled).toEqual([200, 503]);
});

test('a failed cleanup preserves the status, and connection errors keep their message', async () => {
  const url = 'http://localhost/iframe.html';
  expect(
    await probeStorybook(url, 2000, () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            cancel() {
              throw new Error('already closed');
            },
          }),
          { status: 502 }
        )
      )
    )
  ).toBe('HTTP 502');
  expect(
    await probeStorybook(url, 2000, () => Promise.reject(new Error('offline')))
  ).toBe('offline');
});
