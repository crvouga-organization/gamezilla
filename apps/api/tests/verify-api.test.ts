import { expect, test } from 'bun:test';
import { verifyApi } from '../scripts/verify-api';

function group() {
  const exit = Promise.withResolvers<number>();
  let stops = 0;
  return {
    exited: exit.promise,
    finish: exit.resolve,
    stop: async () => {
      stops += 1;
    },
    stops: () => stops,
  };
}

for (const code of [0, 1, 143]) {
  test(`verification forwards the test exit code ${String(code)} and closes both groups`, async () => {
    const api = group();
    const tests = group();
    tests.finish(code);
    const result = await verifyApi(
      () => api,
      async () => undefined,
      () => tests,
      new AbortController().signal
    );
    expect(result).toBe(code);
    expect([api.stops(), tests.stops()]).toEqual([1, 1]);
  });
}

test('a cancelled readiness wait stops the server without starting tests', async () => {
  const controller = new AbortController();
  const api = group();
  const wait = Promise.withResolvers<void>();
  const pending = verifyApi(
    () => api,
    () => wait.promise,
    () => {
      throw new Error('tests should not start');
    },
    controller.signal
  );
  controller.abort();
  expect(await pending).toBe(1);
  expect(api.stops()).toBe(1);
});

for (const event of ['server exit', 'interruption']) {
  test(`a queued test is cleaned up on ${event}`, async () => {
    const controller = new AbortController();
    const api = group();
    const tests = group();
    const started = Promise.withResolvers<void>();
    const pending = verifyApi(
      () => api,
      async () => undefined,
      () => {
        started.resolve();
        return tests;
      },
      controller.signal
    );
    await started.promise;
    if (event === 'server exit') api.finish(0);
    else controller.abort();
    expect(await pending).toBe(1);
    expect([api.stops(), tests.stops()]).toEqual([1, 1]);
  });
}

test('an existing server remains outside the verification process group', async () => {
  const tests = group();
  tests.finish(0);
  const result = await verifyApi(
    undefined,
    async () => {
      throw new Error('server already running');
    },
    () => tests,
    new AbortController().signal
  );
  expect(result).toBe(0);
  expect(tests.stops()).toBe(1);
});

test('cancelling startup stops readiness polling without launching tests', async () => {
  const api = group();
  const controller = new AbortController();
  const started = Promise.withResolvers<AbortSignal>();
  const pending = verifyApi(
    () => api,
    (_api, signal) => {
      started.resolve(signal);
      return new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    },
    () => {
      throw new Error('tests started after cancellation');
    },
    controller.signal
  );
  const startup = await started.promise;
  expect(startup.aborted).toBe(false);
  controller.abort();
  expect(await pending).toBe(1);
  expect(startup.aborted).toBe(true);
  expect(api.stops()).toBe(1);
});

test('failed startup closes the API process exactly once and preserves the failure', async () => {
  const api = group();
  await expect(
    verifyApi(
      () => api,
      async () => {
        throw new Error('health probe failed');
      },
      () => {
        throw new Error('tests must not start');
      },
      new AbortController().signal
    )
  ).rejects.toThrow('health probe failed');
  expect(api.stops()).toBe(1);
});
