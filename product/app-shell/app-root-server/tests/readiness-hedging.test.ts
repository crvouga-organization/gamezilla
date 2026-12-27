import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import {
  probePubSub,
  READINESS_HEDGE_AFTER_MS,
  READINESS_PUBSUB_HEDGE_AFTER_MS,
  readinessWithDatabase,
} from '@product/app-root-server/readiness';

type Handle = { readonly db: SqlClient; readonly release: () => void };

async function settleMicrotasks(): Promise<void> {
  for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
}

async function withMemoryDb(work: (db: SqlClient) => Promise<void>) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await work(db);
  } finally {
    await db.disconnect();
  }
}

const BASE_PUBSUB = {
  subscribe: () => () => undefined,
  status: () => 'connected' as const,
  onStatus: () => () => undefined,
  close: () => undefined,
};

test('readinessWithDatabase replaces a failed Postgres hedge immediately while the first attempt is still stalled', () =>
  withMemoryDb(async (db) => {
    const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
    const stalled = Promise.withResolvers<Handle>();
    const released: string[] = [];
    let opens = 0;
    const pending = readinessWithDatabase({ clock, timers }, () => {
      opens += 1;
      if (opens === 1) return stalled.promise;
      if (opens === 2) {
        return Promise.reject(new Error('This socket has been closed'));
      }
      return Promise.resolve({
        db,
        release: () => released.push('replacement'),
      });
    });
    await settleMicrotasks();
    expect(opens).toBe(1);
    clock.set(1_000_000 + READINESS_HEDGE_AFTER_MS);
    const body = await pending;
    expect(opens).toBe(3);
    expect(body.status).toBe('pass');
    expect(body.checks['postgres:responseTime']?.[0]?.observedValue).toBe(
      READINESS_HEDGE_AFTER_MS
    );
    expect(released).toEqual(['replacement']);
    expect(clock.nextDueAt()).toBeNull();
    stalled.resolve({ db, release: () => released.push('stalled') });
    await settleMicrotasks();
    expect(released).toEqual(['replacement', 'stalled']);
  }));

test('readinessWithDatabase hedges a stalled Postgres retry after an immediate closed-socket failure', () =>
  withMemoryDb(async (db) => {
    const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
    const stalledRetry = Promise.withResolvers<Handle>();
    const released: string[] = [];
    let opens = 0;
    const pending = readinessWithDatabase({ clock, timers }, () => {
      opens += 1;
      if (opens === 1) {
        return Promise.reject(new Error('This socket has been closed'));
      }
      if (opens === 2) return stalledRetry.promise;
      return Promise.resolve({ db, release: () => released.push('hedge') });
    });
    await settleMicrotasks();
    expect(opens).toBe(2);
    clock.set(1_000_000 + READINESS_HEDGE_AFTER_MS);
    const body = await pending;
    expect(opens).toBe(3);
    expect(body.status).toBe('pass');
    expect(body.checks['postgres:responseTime']?.[0]?.observedValue).toBe(
      READINESS_HEDGE_AFTER_MS
    );
    expect(released).toEqual(['hedge']);
    expect(clock.nextDueAt()).toBeNull();
    stalledRetry.resolve({
      db,
      release: () => released.push('stalled-retry'),
    });
    await settleMicrotasks();
    expect(released).toEqual(['hedge', 'stalled-retry']);
  }));

test('readinessWithDatabase starts the hedge timer after prepareDb so cold module load does not burn the hedge', () =>
  withMemoryDb(async (db) => {
    const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
    const moduleReady = Promise.withResolvers<void>();
    const stalledFirstOpen = Promise.withResolvers<Handle>();
    const released: string[] = [];
    let opens = 0;
    const pending = readinessWithDatabase(
      { clock, timers },
      () => {
        opens += 1;
        if (opens === 1) return stalledFirstOpen.promise;
        return Promise.resolve({ db, release: () => released.push('hedge') });
      },
      { prepareDb: () => moduleReady.promise }
    );
    await settleMicrotasks();
    clock.set(1_000_000 + READINESS_HEDGE_AFTER_MS + 25);
    await settleMicrotasks();
    expect(opens).toBe(0);
    moduleReady.resolve();
    await settleMicrotasks();
    expect(opens).toBe(1);
    clock.set(1_000_000 + READINESS_HEDGE_AFTER_MS * 2 + 25);
    const body = await pending;
    expect(opens).toBe(2);
    expect(body.status).toBe('pass');
    expect(body.checks['postgres:responseTime']?.[0]?.observedValue).toBe(
      READINESS_HEDGE_AFTER_MS * 2 + 25
    );
    expect(released).toEqual(['hedge']);
    stalledFirstOpen.resolve({ db, release: () => released.push('stalled') });
    await settleMicrotasks();
    expect(released).toEqual(['hedge', 'stalled']);
  }));

test('probePubSub hedges at the same 25 ms budget as Postgres and replaces a failed hedge while the first publish is still stalled', async () => {
  expect(READINESS_HEDGE_AFTER_MS).toBeLessThanOrEqual(25);
  expect(READINESS_PUBSUB_HEDGE_AFTER_MS).toBe(READINESS_HEDGE_AFTER_MS);
  const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
  const stalled = Promise.withResolvers<void>();
  let publishes = 0;
  const pending = probePubSub(
    { clock, timers },
    {
      ...BASE_PUBSUB,
      publish: () => {
        publishes += 1;
        if (publishes === 1) return stalled.promise;
        if (publishes === 2) {
          return Promise.reject(new Error('transient hub reset'));
        }
        return Promise.resolve();
      },
    }
  );
  await settleMicrotasks();
  expect(publishes).toBe(1);
  clock.set(1_000_000 + READINESS_PUBSUB_HEDGE_AFTER_MS);
  const result = await pending;
  expect(publishes).toBe(3);
  expect(result.status).toBe('pass');
  expect(result.observedValue).toBe(READINESS_PUBSUB_HEDGE_AFTER_MS);
  expect(clock.nextDueAt()).toBeNull();
  stalled.resolve();
});
