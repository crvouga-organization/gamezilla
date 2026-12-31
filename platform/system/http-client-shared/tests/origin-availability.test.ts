import { expect, test } from 'bun:test';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { createHealthOriginAvailability } from '@platform/http-client-shared/origin-availability';
import { createOriginAwareFetch } from '@platform/http-client-shared/origin-aware-fetch';
import { jitteredBackoffMs } from '@platform/http-client-shared/origin-health-probe';
import type { HttpFetch } from '@platform/http-client-shared/types';

const HEALTH = 'http://localhost:8788/api/health';
const SESSION = 'http://localhost:8788/api/auth/get-session';
const OTHER = 'https://example.test/v1';

function jsonOk(): Response {
  return new Response(JSON.stringify({ status: 'ok' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createManualTimers(): {
  readonly timers: Timers;
  fireNext(): void;
  pendingCount(): number;
} {
  const pending: { id: number; fn: () => void }[] = [];
  let nextId = 1;
  return {
    timers: {
      setTimeout: (fn) => {
        const id = nextId;
        nextId += 1;
        pending.push({ id, fn });
        return id;
      },
      clearTimeout: (handle) => {
        const index = pending.findIndex((item) => item.id === handle);
        if (index >= 0) pending.splice(index, 1);
      },
      setInterval: () => 0,
      clearInterval: () => undefined,
    },
    fireNext: () => {
      const item = pending.shift();
      item?.fn();
    },
    pendingCount: () => pending.length,
  };
}

function createClock(): Clock {
  let now = 0;
  return {
    now: () => {
      now += 1;
      return now;
    },
  };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    if (predicate()) return;
    await flush();
  }
  throw new Error('waitFor timed out');
}

test('createHealthOriginAvailability while down, inner fetch is health-only', async () => {
  const calls: string[] = [];
  const fetchFn: HttpFetch = async (input) => {
    calls.push(String(input));
    throw new HttpNetworkError('down');
  };
  const { timers } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  await waitFor(() => availability.getSnapshot().phase === 'unavailable');
  await expect(gated(SESSION)).rejects.toBeInstanceOf(HttpNetworkError);
  await flush();
  expect(calls).toEqual([HEALTH]);
  expect(availability.getSnapshot().phase).not.toBe('available');
  availability.stop();
});

test('createHealthOriginAvailability waiters resolve after a successful probe', async () => {
  const calls: string[] = [];
  let healthOk = false;
  const fetchFn: HttpFetch = async (input) => {
    const href = String(input);
    calls.push(href);
    if (href === HEALTH) {
      if (!healthOk) throw new HttpNetworkError('down');
      return jsonOk();
    }
    return new Response(null, { status: 200 });
  };
  const { timers, fireNext, pendingCount } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  await waitFor(
    () =>
      availability.getSnapshot().phase === 'unavailable' && pendingCount() === 1
  );
  await expect(gated(SESSION)).rejects.toBeInstanceOf(HttpNetworkError);
  const waiter = availability.waitUntilAvailable();
  healthOk = true;
  fireNext();
  await flush();
  await waiter;
  const response = await gated(SESSION);
  expect(response.status).toBe(200);
  expect(calls.filter((href) => href === SESSION)).toEqual([SESSION]);
  expect(availability.getSnapshot().phase).toBe('available');
  availability.stop();
});

test('createHealthOriginAvailability a later network error returns to probing', async () => {
  let healthOk = true;
  const fetchFn: HttpFetch = async (input) => {
    if (String(input) === HEALTH) {
      if (!healthOk) throw new HttpNetworkError('down');
      return jsonOk();
    }
    throw new HttpNetworkError('dropped');
  };
  const { timers } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  await waitFor(() => availability.getSnapshot().phase === 'available');
  healthOk = false;
  await expect(gated(SESSION)).rejects.toBeInstanceOf(HttpNetworkError);
  await waitFor(() => availability.getSnapshot().phase !== 'available');
  expect(availability.getSnapshot().phase).not.toBe('available');
  availability.stop();
});

test('createHealthOriginAvailability does not open after N failures — still recovers on health ok', async () => {
  let healthOk = false;
  let healthCalls = 0;
  const fetchFn: HttpFetch = async (input) => {
    if (String(input) !== HEALTH) {
      if (!healthOk) throw new Error('origin request while down');
      return new Response(null, { status: 200 });
    }
    healthCalls += 1;
    if (!healthOk) throw new HttpNetworkError('down');
    return jsonOk();
  };
  const { timers, fireNext, pendingCount } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
    initialBackoffMs: 1,
    maxBackoffMs: 8,
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  await waitFor(
    () =>
      availability.getSnapshot().phase === 'unavailable' && pendingCount() === 1
  );
  await expect(gated(SESSION)).rejects.toBeInstanceOf(HttpNetworkError);
  const waiter = availability.waitUntilAvailable();
  for (let i = 0; i < 8; i += 1) {
    fireNext();
    await waitFor(
      () =>
        availability.getSnapshot().phase === 'unavailable' &&
        pendingCount() === 1
    );
  }
  expect(healthCalls).toBeGreaterThan(3);
  expect(availability.getSnapshot().phase).not.toBe('available');
  healthOk = true;
  fireNext();
  await flush();
  await waiter;
  const response = await gated(SESSION);
  expect(response.status).toBe(200);
  availability.stop();
});

test('createHealthOriginAvailability other origins bypass the gate while down', async () => {
  const calls: string[] = [];
  const fetchFn: HttpFetch = async (input) => {
    calls.push(String(input));
    if (String(input) === HEALTH) throw new HttpNetworkError('down');
    return new Response(null, { status: 204 });
  };
  const { timers } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  await waitFor(() => availability.getSnapshot().phase === 'unavailable');
  const response = await gated(OTHER);
  expect(response.status).toBe(204);
  expect(calls).toContain(OTHER);
  availability.stop();
});

test('a request made before the first health check answers is sent, not refused', async () => {
  const calls: string[] = [];
  const fetchFn: HttpFetch = (input) => {
    calls.push(String(input));
    if (String(input) === HEALTH) return new Promise<Response>(() => undefined);
    return Promise.resolve(new Response(null, { status: 200 }));
  };
  const { timers } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  expect((await gated(SESSION)).status).toBe(200);
  availability.stop();

  const starting = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  starting.start();
  expect(starting.getSnapshot().phase).toBe('probing');
  const response = await createOriginAwareFetch({
    fetch: fetchFn,
    availability: starting,
  })(SESSION);
  expect(response.status).toBe(200);
  expect(calls).toEqual([SESSION, HEALTH, SESSION]);
  starting.stop();
});

test('non-ok HTTP responses such as 404 or 503 do not promote origin availability', async () => {
  const { timers } = createManualTimers();
  let status = 404;
  const fetchFn: HttpFetch = (input) => {
    if (String(input) === HEALTH) return new Promise<Response>(() => undefined);
    return Promise.resolve(new Response(null, { status }));
  };
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  const gated = createOriginAwareFetch({ fetch: fetchFn, availability });
  availability.start();
  expect(availability.getSnapshot().phase).toBe('probing');

  expect((await gated(SESSION)).status).toBe(404);
  expect(availability.getSnapshot().phase).toBe('probing');

  status = 503;
  expect((await gated(SESSION)).status).toBe(503);
  expect(availability.getSnapshot().phase).toBe('probing');

  status = 200;
  expect((await gated(SESSION)).status).toBe(200);
  expect(availability.getSnapshot().phase).toBe('available');
  availability.stop();
});

test('zero backoff is refused: a zero backoff never grows and probes in a tight loop', () => {
  const fetchFn: HttpFetch = async () => jsonOk();
  const { timers } = createManualTimers();
  expect(() =>
    createHealthOriginAvailability({
      healthUrl: HEALTH,
      fetch: fetchFn,
      timers,
      clock: createClock(),
      initialBackoffMs: 0,
    })
  ).toThrow('origin availability initialBackoffMs must be positive');
  expect(() =>
    createHealthOriginAvailability({
      healthUrl: HEALTH,
      fetch: fetchFn,
      timers,
      clock: createClock(),
      maxBackoffMs: 0,
    })
  ).toThrow('origin availability maxBackoffMs must be positive');
});

test('waitUntilAvailable rejects for an already-aborted signal even when available', async () => {
  const fetchFn: HttpFetch = async () => jsonOk();
  const { timers } = createManualTimers();
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: fetchFn,
    timers,
    clock: createClock(),
  });
  availability.noteSuccess();
  expect(availability.getSnapshot().phase).toBe('available');
  const controller = new AbortController();
  controller.abort();
  await expect(
    availability.waitUntilAvailable(controller.signal)
  ).rejects.toBeDefined();
  availability.stop();
});

test('the first health check waits until server contact is allowed', async () => {
  const allowed = Promise.withResolvers<void>();
  const manual = createManualTimers();
  let probes = 0;
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch: () => {
      probes += 1;
      return Promise.resolve(jsonOk());
    },
    timers: manual.timers,
    clock: createClock(),
    startAfter: allowed.promise,
  });
  availability.start();
  await availability.refresh();
  expect(probes).toBe(0);
  expect(availability.getSnapshot()).toMatchObject({
    phase: 'probing',
    notAskedYet: true,
  });
  expect(availability.isKnownUnreachable()).toBe(false);
  allowed.resolve();
  await availability.waitUntilAvailable();
  expect(probes).toBe(1);
  expect(availability.getSnapshot().notAskedYet).toBe(false);
  availability.stop();
});

test('origin probe backoff applies equal jitter when random is provided', () => {
  expect(jitteredBackoffMs(60_000, undefined)).toBe(60_000);
  expect(jitteredBackoffMs(60_000, () => 0)).toBe(30_000);
  expect(jitteredBackoffMs(60_000, () => 1)).toBe(60_000);
});
