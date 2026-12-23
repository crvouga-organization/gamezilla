import { expect, test } from 'bun:test';
import { attributionOfOwnRequest } from './steps/request-attribution';

function quietTrail(arrivesAfterReads: number) {
  let asked = false;
  let reads = 0;
  let elapsed = 0;
  return {
    probe: {
      ask: () =>
        new Promise<void>((resolve) => {
          asked = true;

          resolve();
        }),
      read: () => {
        reads += 1;
        const answered = asked && reads > arrivesAfterReads ? 1 : 0;
        return Promise.resolve({ answered, nameless: 0 });
      },
    },
    wait: {
      maxWaitMs: 100,
      retryMs: 10,
      now: () => elapsed,
      sleep: (ms: number) =>
        new Promise<void>((resolve) => {
          elapsed += ms;

          resolve();
        }),
    },
  };
}

test('a quiet environment is checked with a request of its own', async () => {
  const trail = quietTrail(2);
  expect(await attributionOfOwnRequest(trail.probe, trail.wait)).toEqual({
    answered: 1,
    nameless: 0,
  });
});

test('a trail that never keeps the request still reports none answered', async () => {
  const trail = quietTrail(Number.MAX_SAFE_INTEGER);
  expect(await attributionOfOwnRequest(trail.probe, trail.wait)).toEqual({
    answered: 0,
    nameless: 0,
  });
});
