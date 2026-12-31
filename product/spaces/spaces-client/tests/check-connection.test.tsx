import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import type { Timers } from '@platform/clock-shared/types';
import {
  createHealthOriginAvailability,
  type OriginAvailability,
} from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useCheckConnection } from '@product/spaces-client/use-check-connection';
import { render } from '@solidjs/testing-library';
import { syncEngineDouble } from './sync-engine-double';

const HEALTH_URL = 'https://api.example.test/api/health';

function manualTimers(): Timers & { readonly advance: (ms: number) => void } {
  let now = 0;
  let nextId = 0;
  const due = new Map<
    number,
    { readonly at: number; readonly run: () => void }
  >();
  const advance = (ms: number): void => {
    now += ms;
    for (const [id, timer] of [...due.entries()]) {
      if (timer.at > now) continue;
      due.delete(id);
      timer.run();
    }
  };
  return {
    advance,
    setTimeout: (run, ms) => {
      nextId += 1;
      due.set(nextId, { at: now + ms, run });
      return nextId;
    },
    clearTimeout: (id) => {
      if (typeof id === 'number') due.delete(id);
    },
    setInterval: () => {
      throw new Error('no intervals in this test');
    },
    clearInterval: () => undefined,
  };
}

function openingDevice() {
  const timers = manualTimers();
  let answerHealth = (): void => undefined;
  const origin: OriginAvailability = createHealthOriginAvailability({
    healthUrl: HEALTH_URL,
    fetch: () =>
      new Promise<Response>((resolve) => {
        answerHealth = () =>
          resolve(new Response(JSON.stringify({ status: 'ok' })));
      }),
    timers,
    clock: { now: () => 0 },
  });
  let online = true;
  const sweeps: ('refused' | 'sent')[] = [];
  const engine = syncEngineDouble({
    refreshQueries: () => {
      const answered = origin.getSnapshot().phase === 'available';
      sweeps.push(answered ? 'sent' : 'refused');
      online = answered;
      return Promise.resolve();
    },
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online }),
      subscribe: () => () => undefined,
    },
  });
  origin.start();
  return { timers, origin, engine, sweeps, answerHealth: () => answerHealth() };
}

function mountCheck(device: ReturnType<typeof openingDevice>) {
  let check: (() => Promise<boolean>) | undefined;
  function Probe() {
    check = useCheckConnection();
    return null;
  }
  render(() => (
    <ClockProvider clock={{ now: () => 0 }} timers={device.timers}>
      <OriginAvailabilityProvider value={device.origin}>
        <SyncEngineProvider value={device.engine}>
          <Probe />
        </SyncEngineProvider>
      </OriginAvailabilityProvider>
    </ClockProvider>
  ));
  if (check === undefined) throw new Error('the check never mounted');
  return check;
}

// regression: puzzle-link-offline-before-origin-answers
test('a link opened on a connected device is not told it is offline while the app is still opening', async () => {
  const device = openingDevice();
  const check = mountCheck(device);

  const answer = check();
  device.answerHealth();

  expect(await answer).toBe(true);
  expect(device.sweeps).toEqual(['sent']);
});

test('a check whose server never answers stops waiting after its budget and answers from the status it has', async () => {
  const device = openingDevice();
  const check = mountCheck(device);

  const answer = check();
  await Promise.resolve();
  device.timers.advance(3_000);

  expect(await answer).toBe(true);
  expect(device.sweeps).toEqual([]);
});
