import { expect, test } from 'bun:test';
import { restoreSpaceConnection } from '@libs/spaces-harness-ts/space-idle-actions';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { fakeProductHarness } from './fake-product-harness';

function reconnectRig(previousAt: number, deliveryMs: number) {
  const { clock } = createHarnessClock({ startMs: 1000 });
  let activityAt = previousAt;
  let returnedAt: number | undefined;
  const s = fakeProductHarness({
    actors: new Map([
      [
        'alice',
        {
          ui: {
            get: () => ({
              layout: () => Promise.resolve(null),
              text: () =>
                new Promise((resolve) => {
                  resolve(String(activityAt));
                }),
            }),
          },
        },
      ],
    ]),
    harness: { client: () => Promise.resolve({}), heal: () => {} },
    session: {
      // regression: reconnect-fixture-capability-metadata
      caps: new Set(['partition']),
      ports: { clock },
      network: {
        heal: () => {
          returnedAt = clock.now();
          if (deliveryMs === 0) activityAt = returnedAt;
        },
      },
      advanceTime: (ms: number) => {
        clock.advance(ms);
        if (returnedAt !== undefined && clock.now() >= returnedAt + deliveryMs)
          activityAt = returnedAt;
        return Promise.resolve();
      },
      waitForIdle: () => Promise.resolve(),
      scheduler: { virtual: true, starvedAdvances: () => 0 },
    },
  });
  return { s, clock };
}

test('reconnection in the same clock tick accepts already-current activity', async () => {
  // regression: space-reconnect-same-tick-activity
  const { s, clock } = reconnectRig(1000, 0);
  await Promise.resolve(restoreSpaceConnection.act(s, 'alice'));
  expect(clock.now()).toBe(1000);
});

test.each([0, 100, 300, 1000])(
  'reconnection waits for current activity delivered after %i virtual milliseconds',
  async (deliveryMs) => {
    const { s, clock } = reconnectRig(999, deliveryMs);
    await Promise.resolve(restoreSpaceConnection.act(s, 'alice'));
    expect(clock.now()).toBe(1000 + deliveryMs);
  }
);
