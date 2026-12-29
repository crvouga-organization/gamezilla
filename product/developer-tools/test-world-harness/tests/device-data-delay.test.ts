import '@product/test-world-harness/preload';

import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { ensureActor } from '@product/test-world-harness/actor-ui';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import { createHarnessDeviceDataDelays } from '@product/test-world-harness/device-data-delay';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { openFreshHarnessClientSql } from '@product/test-world-harness/sql';
import type { HarnessSql } from '@product/test-world-harness/sql-types';

const ROUND_TRIP_MS = 10;
const LONGER_THAN_ANY_TEST_MS = 3_600_000;

const opened: HarnessSql[] = [];

afterEach(async () => {
  for (const database of opened.splice(0)) await database.disconnect();
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
}

async function openPhone() {
  const { clock, timers } = createHarnessClock();
  const database = await openFreshHarnessClientSql('phone', clock, 1);
  opened.push(database);
  await database.sqlClient.run(
    sql`CREATE TABLE notes (id TEXT PRIMARY KEY, words TEXT)`
  );
  const delays = createHarnessDeviceDataDelays(timers);
  const phone = delays.clientOf('phone', database.sqlClient);
  const answers: string[] = [];
  const heard = (what: string): void => {
    answers.push(`${what} after ${clock.now()} ms`);
  };
  return {
    answers,
    clock,
    delays,
    phone,
    ask: (what: string, call: (phone: SqlClient) => Promise<unknown>): void => {
      void call(phone).then(
        () => heard(what),
        () => heard(`${what} refused`)
      );
    },
    pass: async (ms: number): Promise<void> => {
      await settle();
      clock.advance(ms);
      await settle();
    },
  };
}

const write = (id: string) => (phone: SqlClient) =>
  phone.run(sql`INSERT INTO notes (id, words) VALUES (${id}, ${'words'})`);

const read = (phone: SqlClient) =>
  phone.query(sql<{ id: string }>`SELECT id FROM notes`);

test('a device that is not slow is answered without waiting for the clock', async () => {
  const { answers, ask, clock } = await openPhone();
  ask('write', write('first'));
  ask('read', read);
  ask('prepared', (phone) =>
    phone.prepare(sql<{ id: string }>`SELECT id FROM notes`).query()
  );
  await settle();
  expect(answers.toSorted()).toEqual([
    'prepared after 0 ms',
    'read after 0 ms',
    'write after 0 ms',
  ]);
  expect(clock.nextDueAt()).toBeNull();
});

test('a slow device answers one question after the other, each after one round trip', async () => {
  const { answers, ask, delays, pass, phone } = await openPhone();
  delays.set('phone', ROUND_TRIP_MS);
  const statement = phone.prepare(sql<{ id: string }>`SELECT id FROM notes`);
  ask('write', write('first'));
  ask('read', read);
  ask('prepared', () => statement.query());
  await settle();
  expect(answers).toEqual([]);
  for (let trip = 0; trip < 3; trip++) await pass(ROUND_TRIP_MS);
  expect(answers).toEqual([
    'write after 10 ms',
    'read after 20 ms',
    'prepared after 30 ms',
  ]);
});

test('a whole transaction is one round trip', async () => {
  const { answers, ask, delays, pass, phone } = await openPhone();
  delays.set('phone', ROUND_TRIP_MS);
  ask('transaction', () =>
    phone.transaction(async (tx) => {
      await write('first')(tx);
      await write('second')(tx);
    })
  );
  await settle();
  expect(answers).toEqual([]);
  await pass(ROUND_TRIP_MS);
  expect(answers).toEqual(['transaction after 10 ms']);
  delays.set('phone', 0);
  expect(await read(phone)).toEqual([{ id: 'first' }, { id: 'second' }]);
});

test('a refusal takes as long as an answer, and the next question is still answered', async () => {
  const { answers, ask, delays, pass } = await openPhone();
  delays.set('phone', ROUND_TRIP_MS);
  ask('write', write('first'));
  ask('the same write', write('first'));
  ask('read', read);
  for (let trip = 0; trip < 3; trip++) await pass(ROUND_TRIP_MS);
  expect(answers).toEqual([
    'write after 10 ms',
    'the same write refused after 20 ms',
    'read after 30 ms',
  ]);
});

test('a device that is fast again answers what waits, in the order it was asked', async () => {
  const { answers, ask, clock, delays } = await openPhone();
  delays.set('phone', LONGER_THAN_ANY_TEST_MS);
  ask('first', read);
  ask('second', read);
  await settle();
  delays.set('phone', 0);
  ask('third', read);
  await settle();
  expect(answers).toEqual([
    'first after 0 ms',
    'second after 0 ms',
    'third after 0 ms',
  ]);
  expect(clock.nextDueAt()).toBeNull();
});

test('only the device that was made slow is slow', async () => {
  const { answers, ask, delays } = await openPhone();
  delays.set('tablet', LONGER_THAN_ANY_TEST_MS);
  ask('read', read);
  await settle();
  expect(answers).toEqual(['read after 0 ms']);
});

test('round trips report the actual delay only while watched', async () => {
  const { delays, ask, pass } = await openPhone();
  const seen: [string, number][] = [];
  const stop = delays.onRoundTrip((id, ms) => seen.push([id, ms]));
  delays.set('phone', ROUND_TRIP_MS);
  expect(seen).toEqual([]);
  const restore = delays.suspend('phone');
  ask('fast', read);
  restore();
  ask('slow', read);
  await pass(ROUND_TRIP_MS);
  stop();
  ask('unobserved', read);
  await pass(ROUND_TRIP_MS);
  expect(seen).toEqual([
    ['phone', 0],
    ['phone', ROUND_TRIP_MS],
  ]);
});

const SYSTEM = defineProductSystem(composeHarnessSlices('slow-device', []));
const LOOKS_FOR_UNSENT_CHANGES_WITHIN_MS = 5_000;
const MOST_TURNS_TO_CLOSE = 2_000;

async function openAppThatWaitsForItsDatabase(
  s: ProductHarness
): Promise<void> {
  await ensureActor(s, 'alice');
  const { env } = await s.harness.spawnClient('alice');
  env.serverDemand?.need('unsent-changes');
  s.harness.setDeviceDataDelay('alice', LONGER_THAN_ANY_TEST_MS);
  await s.session.advanceTime(LOOKS_FOR_UNSENT_CHANGES_WITHIN_MS);
}

async function isOver(work: Promise<unknown>): Promise<boolean> {
  let over = false;
  void work.then(() => {
    over = true;
  });
  for (let turn = 0; turn < MOST_TURNS_TO_CLOSE; turn++) {
    if (over) return true;
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
  return over;
}

test(
  'an app waits for its database before it is closed',
  async () => {
    await using harness = await openHarness(SYSTEM);
    const seen = await harness.read(async (s: ProductHarness) => {
      await openAppThatWaitsForItsDatabase(s);
      const closing = (await s.harness.spawnClient('alice')).close();
      const overWhileSlow = await isOver(closing);
      s.harness.setDeviceDataDelay('alice', 0);
      return { overWhileSlow, over: await isOver(closing) };
    });
    expect(seen).toEqual({ overWhileSlow: false, over: true });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test.each(['restartActor', 'resetActor'] as const)(
  '%s closes an app that waits for a slow device, and no time passes',
  async (closing) => {
    await using harness = await openHarness(SYSTEM);
    const seen = await harness.read(async (s: ProductHarness) => {
      await openAppThatWaitsForItsDatabase(s);
      const before = s.harness.clock.now();
      const over = await isOver(s.runtime[closing]('alice'));
      return { over, passedMs: s.harness.clock.now() - before };
    });
    expect(seen).toEqual({ over: true, passedMs: 0 });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'a system closes while one of its devices is slow',
  async () => {
    const harness = await openHarness(SYSTEM);
    const phones = await harness.read(async (s: ProductHarness) => {
      await openAppThatWaitsForItsDatabase(s);
      return s.harness;
    });
    expect(phones.clientIds()).toEqual(['alice']);
    await harness[Symbol.asyncDispose]();
    expect(phones.clientIds()).toEqual([]);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
