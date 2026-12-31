import { expect, test } from 'bun:test';
import { deferredModule } from '@platform/async-shared/deferred';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { createVirtualClock } from '@platform/test-runtime-shared/clock';
import { createScheduler } from '@platform/test-runtime-shared/scheduler';
import { createTimers } from '@platform/test-runtime-shared/timers';
import { createHarnessNet } from '@product/test-world-harness/net';
import {
  createHarnessDomWait,
  createSerializedRunFor,
} from '@product/test-world-harness/wait-pump';

// regression: harness-advance-expires-healthy-http
test('two quiet minutes let healthy HTTP finish before its request deadline', async () => {
  const clock = createVirtualClock();
  const scheduler = createScheduler(clock);
  let answer: (() => void) | undefined;
  const fetch = createDeadlineFetch({
    timers: createTimers(scheduler),
    fetch: () =>
      new Promise<Response>((resolve) => {
        answer = () =>
          resolve(
            new Response(
              new ReadableStream({
                start(controller) {
                  setImmediate(() => {
                    controller.enqueue(new TextEncoder().encode('accepted'));
                    controller.close();
                  });
                },
              })
            )
          );
      }),
  });
  let result: unknown;
  scheduler.scheduleAfter(100, () => {
    void fetch('https://app.example.invalid/api/mutations')
      .then((response) => response.text())
      .then(
        (text) => {
          result = text;
        },
        (error: unknown) => {
          result = error;
        }
      );
  });
  const runFor = createSerializedRunFor(scheduler, {
    after: async () => {
      answer?.();
    },
  });
  await runFor(120_000);
  expect(result).toBe('accepted');
  expect(clock.now()).toBe(120_000);
});

test('a deliberately held answer still reaches its virtual request deadline', async () => {
  const clock = createVirtualClock();
  const scheduler = createScheduler(clock);
  const net = createHarnessNet();
  let accepted = 0;
  net.holdHttp('alice', '/api/mutations').acceptWithoutAnswer();
  const fetch = createDeadlineFetch({
    timers: createTimers(scheduler),
    fetch: net.wrapHop('alice', 'server', async () => {
      accepted++;
      return new Response('accepted');
    }),
  });
  let result: unknown;
  scheduler.scheduleAfter(100, () => {
    void fetch('https://app.example.invalid/api/mutations', {
      method: 'POST',
    }).catch((error: unknown) => {
      result = error;
    });
  });
  await createSerializedRunFor(scheduler)(120_000);
  expect(accepted).toBe(1);
  expect(result).toBeInstanceOf(HttpNetworkError);
  expect(clock.now()).toBe(120_000);
});

test('a watchdog never fires because the code it waits for is slow to load', async () => {
  const clock = createVirtualClock();
  const scheduler = createScheduler(clock);
  const timers = createTimers(scheduler);
  const code = deferredModule(async () => {
    for (let turn = 0; turn < 50; turn++)
      await new Promise<void>((resolve) => setImmediate(resolve));
    return 'ready';
  });
  let result = 'loading';
  scheduler.scheduleAfter(100, () => {
    const watchdog = timers.setTimeout(() => {
      result = 'stuck';
    }, 30_000);
    void code.load().then((loaded) => {
      timers.clearTimeout(watchdog);
      result = loaded;
    });
  });
  await createSerializedRunFor(scheduler)(120_000);
  expect(result).toBe('ready');
});

test('the DOM deadline and the simulated interaction advance on the same clock', async () => {
  const scheduler = createScheduler(createVirtualClock());
  const { clock, pump } = createHarnessDomWait({
    scheduler: { underlying: scheduler, virtual: true },
  });
  const start = clock.now();
  let fired = false;
  scheduler.scheduleAfter(900, () => {
    fired = true;
  });
  await pump();
  expect(clock.now() - start).toBe(500);
  expect(fired).toBe(false);
  await pump();
  expect(clock.now() - start).toBe(900);
  expect(fired).toBe(true);
  await pump();
  expect(clock.now() - start).toBe(1400);
});

test('an idle wall-clock session yields without requesting a simulated time step', async () => {
  const underlying = createScheduler(createVirtualClock());
  const steps: number[] = [];
  const { pump } = createHarnessDomWait({
    scheduler: { underlying, virtual: false },
    runFor: async (ms) => {
      steps.push(ms);
    },
  });
  await pump();
  expect(steps).toEqual([0]);
});
