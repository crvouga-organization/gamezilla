import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import {
  createHealthOriginAvailability,
  type OriginAvailability,
} from '@platform/http-client-shared/origin-availability';
import { createOriginAwareFetch } from '@platform/http-client-shared/origin-aware-fetch';
import type { HttpFetch } from '@platform/http-client-shared/types';

const HEALTH = 'https://www.example.test/api/health';
const QUERY = 'https://www.example.test/api/query';
const PICTURE = 'https://www.example.test/art/board.png';
const PROVEN_WITHIN_MS = 5_000;

const running: OriginAvailability[] = [];

afterEach(() => {
  for (const availability of running.splice(0)) availability.stop();
});

function openApp({
  isLooking = true,
  ...options
}: {
  readonly isLooking?: boolean;
  readonly startAfter?: Promise<void>;
  readonly onDeviceReturn?: (returned: () => void) => void;
} = {}) {
  const time = createHarnessClock();
  const calls: string[] = [];
  const server = { isUp: true };
  const fetchFn: HttpFetch = (input) => {
    calls.push(new URL(String(input)).pathname);
    if (!server.isUp) return Promise.reject(new HttpNetworkError('down'));
    return Promise.resolve(Response.json({ status: 'ok' }));
  };
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers: time.timers,
    clock: time.clock,
    provenByUseWithinMs: PROVEN_WITHIN_MS,
    ...options,
  });
  running.push(availability);
  if (isLooking) availability.start();
  return {
    availability,
    calls,
    server,
    send: createOriginAwareFetch({ fetch: fetchFn, availability }),
    phase: () => availability.getSnapshot().phase,
    pass: async (ms: number) => {
      time.clock.advance(ms);
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    },
  };
}

// regression: every-open-asks-whether-the-server-is-up
test('a server that answers what the app asks is never asked whether it is up', async () => {
  const app = openApp();
  expect(app.phase()).toBe('probing');

  await app.send(QUERY);
  await app.pass(10 * PROVEN_WITHIN_MS);

  expect(app.phase()).toBe('available');
  expect(app.calls).toEqual(['/api/query']);
});

test('a live link proves the server as well as a request does', async () => {
  const app = openApp();

  app.availability.noteSuccess();
  await app.pass(10 * PROVEN_WITHIN_MS);

  expect(app.phase()).toBe('available');
  expect(app.calls).toEqual([]);
});

test('an app that asks nothing checks the server once', async () => {
  const app = openApp();
  await app.pass(PROVEN_WITHIN_MS - 1);
  expect(app.calls).toEqual([]);

  await app.pass(1);
  expect(app.phase()).toBe('available');
  await app.pass(10 * PROVEN_WITHIN_MS);
  expect(app.calls).toEqual(['/api/health']);
});

test('nothing waits for the proof', async () => {
  const app = openApp();
  await app.availability.waitUntilAvailable();
  expect((await app.send(QUERY)).status).toBe(200);
});

test('the first request that fails checks the server at once and the app hears of its recovery', async () => {
  const app = openApp();
  app.server.isUp = false;
  await expect(app.send(QUERY)).rejects.toBeInstanceOf(HttpNetworkError);
  await app.pass(0);

  expect(app.calls).toEqual(['/api/query', '/api/health']);
  expect(app.phase()).toBe('unavailable');
  expect(app.availability.isKnownUnreachable()).toBe(true);

  app.server.isUp = true;
  await app.pass(1_000);
  expect(app.phase()).toBe('available');
});

test('a device that returns before anything was asked does not check the server', async () => {
  let deviceReturned: () => void = () => undefined;
  const app = openApp({
    onDeviceReturn: (returned) => {
      deviceReturned = returned;
    },
  });
  deviceReturned();
  await app.pass(0);
  expect(app.calls).toEqual([]);

  app.server.isUp = false;
  await app.send(QUERY).catch(() => undefined);
  await app.pass(0);
  app.server.isUp = true;
  deviceReturned();
  await app.pass(0);
  expect(app.phase()).toBe('available');
});

test('a failure before the server is needed is no verdict on the server', async () => {
  const needed = Promise.withResolvers<void>();
  const app = openApp({ startAfter: needed.promise });
  app.server.isUp = false;
  await expect(app.send(QUERY)).rejects.toBeInstanceOf(HttpNetworkError);
  await app.pass(10 * PROVEN_WITHIN_MS);

  expect(app.availability.isKnownUnreachable()).toBe(false);
  expect(app.calls).toEqual(['/api/query']);

  app.server.isUp = true;
  needed.resolve();
  await app.pass(0);
  await app.pass(PROVEN_WITHIN_MS);
  expect(app.phase()).toBe('available');
});

// regression: device-believes-it-is-offline-after-an-old-failure
test('a failure while nobody looks for the server does not hold back the first requests once someone does', async () => {
  const app = openApp({ isLooking: false });
  app.server.isUp = false;
  await expect(app.send(QUERY)).rejects.toBeInstanceOf(HttpNetworkError);
  app.server.isUp = true;
  expect(app.availability.isKnownUnreachable()).toBe(false);

  app.availability.start();
  expect(app.phase()).toBe('probing');
  expect((await app.send(QUERY)).status).toBe(200);

  expect(app.phase()).toBe('available');
  expect(app.calls).toEqual(['/api/query', '/api/query']);
});

test('looking for the server again starts without the verdict of the last look', async () => {
  const app = openApp();
  app.server.isUp = false;
  await app.send(QUERY).catch(() => undefined);
  await app.pass(0);
  expect(app.availability.isKnownUnreachable()).toBe(true);
  app.availability.stop();

  app.server.isUp = true;
  app.availability.start();
  expect((await app.send(QUERY)).status).toBe(200);
  expect(app.phase()).toBe('available');
});

test('files of the website load while its server is down', async () => {
  const app = openApp();
  app.server.isUp = false;
  await app.send(QUERY).catch(() => undefined);
  await app.pass(0);
  expect(app.phase()).toBe('unavailable');

  app.server.isUp = true;
  expect((await app.send(PICTURE)).status).toBe(200);
  expect(app.phase()).toBe('unavailable');
  await expect(app.send(QUERY)).rejects.toBeInstanceOf(HttpNetworkError);
});
