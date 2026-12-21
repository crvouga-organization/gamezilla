import { expect, test } from 'bun:test';
import { verifyApi } from '../scripts/verify-api';

function group() {
  const exit = Promise.withResolvers<number>();
  let stops = 0;
  return {
    exited: exit.promise,
    finish: exit.resolve,
    stop: () =>
      new Promise<void>((resolve) => {
        stops += 1;

        resolve();
      }),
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
      () => Promise.resolve(undefined),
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
  const wait = Promise.withResolvers<undefined>();
  const pending = verifyApi(
    () => api,
    () =>
      new Promise<void>((resolve) => {
        resolve(wait.promise);
      }),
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
    const started = Promise.withResolvers<undefined>();
    const pending = verifyApi(
      () => api,
      () => Promise.resolve(undefined),
      () => {
        started.resolve(undefined);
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
    () => Promise.reject(new Error('server already running')),
    () => tests,
    new AbortController().signal
  );
  expect(result).toBe(0);
  expect(tests.stops()).toBe(1);
});
