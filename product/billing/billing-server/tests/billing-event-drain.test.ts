import { afterEach, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import sql from '@platform/sql-shared/sql';
import {
  processExternalEvents,
  recordExternalEvent,
} from '@platform/sync-engine-server/external-events';
import { billingEventHandler } from '../src/billing-event-handler';
import { dbScope } from './billing-db';
import {
  linkCustomer,
  stubProvider,
  subscriptionStatuses,
} from './stub-provider';

const NOW = 1_800_000_000_000;

const CHANGE: SubscriptionChange = {
  provider: 'stub',
  customerId: 'cus_1',
  subscriptionId: 'sub_1',
  offerPriceKey: 'subscription_monthly',
  subscription: {
    status: 'active',
    periodEndMs: NOW + 1000,
    endsAtPeriodEnd: false,
  },
};

const dbs = dbScope();

afterEach(dbs.closeAll);

async function world() {
  const db = await dbs.open();
  let now = NOW;
  let ids = 0;
  let reachable = true;
  const notified: string[] = [];
  const provider = stubProvider({
    readSubscription: async () => {
      if (!reachable) throw new Error('the payment provider is unreachable');
      return { ...CHANGE, subscription: CHANGE.subscription };
    },
  });
  const deps = {
    getSqlClient: () => db,
    billing: createSubscriptionProviders({ all: [provider], checkout: 'stub' }),
    createId: () => `id-${String(++ids)}`,
    clock: { now: () => now },
    log: createNoopLogger(),
    notifyUser: async (accountId: string) => {
      notified.push(accountId);
    },
  };
  const eventDeps = { db, now: () => now, createId: deps.createId };
  return {
    db,
    notified,
    eventDeps,
    rollback: () =>
      processExternalEvents(
        eventDeps,
        'billing:stub',
        billingEventHandler({ ...deps, billing: null })
      ),
    advance: (ms: number) => {
      now += ms;
    },
    unreachable: () => {
      reachable = false;
    },
    record: (eventId: string) =>
      recordExternalEvent(eventDeps, {
        source: 'billing:stub',
        eventId,
        orderKey: null,
        payload: JSON.stringify({
          change: { kind: 'subscription', ...CHANGE },
          readAtMs: NOW,
        }),
      }),
    drain: () =>
      processExternalEvents(
        eventDeps,
        'billing:stub',
        billingEventHandler(deps)
      ),
  };
}

test('an event that arrives before its customer is linked waits and applies once the link exists', async () => {
  const w = await world();
  expect(await w.record('evt_1')).toBe('recorded');
  expect((await w.drain()).processed).toBe(0);
  expect(await subscriptionStatuses(w.db, 'acc_1')).toEqual([]);
  await linkCustomer(w.db, 'stub', 'cus_1');
  expect((await w.drain()).processed).toBe(0);
  w.advance(61_000);
  expect((await w.drain()).processed).toBe(1);
  expect(await subscriptionStatuses(w.db, 'acc_1')).toEqual(['active']);
  expect(w.notified).toEqual(['acc_1']);
});

test('a duplicate delivery is recorded once and applied once', async () => {
  const w = await world();
  await linkCustomer(w.db, 'stub', 'cus_1');
  expect(await w.record('evt_1')).toBe('recorded');
  expect(await w.record('evt_1')).toBe('duplicate');
  await w.drain();
  await w.drain();
  expect(w.notified).toEqual(['acc_1']);
  expect(
    await w.db.query(
      sql<{ status: string }>`SELECT status FROM sync_engine_external_events`
    )
  ).toEqual([{ status: 'processed' }]);
});

test('events delivered out of order converge on the provider current state', async () => {
  const w = await world();
  await linkCustomer(w.db, 'stub', 'cus_1');
  const stale = {
    kind: 'subscription',
    ...CHANGE,
    subscription: { ...CHANGE.subscription, status: 'ended' },
  };
  await recordExternalEvent(
    { db: w.db, now: () => NOW, createId: () => 'ev-stale' },
    {
      source: 'billing:stub',
      eventId: 'evt_stale',
      orderKey: null,
      payload: JSON.stringify({ change: stale, readAtMs: NOW - 1000 }),
    }
  );
  await w.record('evt_current');
  await w.drain();
  expect(await subscriptionStatuses(w.db, 'acc_1')).toEqual(['active']);
});

test('an event that is tried again while the provider cannot be reached confirms the subscription only as of its reading', async () => {
  const w = await world();
  await linkCustomer(w.db, 'stub', 'cus_1');
  const confirmations = () =>
    w.db.query(
      sql<{ status: string; confirmed_at: string }>`
        SELECT status, confirmed_at FROM billing_subscriptions`
    );
  const read = [
    { status: 'active', confirmed_at: new Date(NOW).toISOString() },
  ];
  await w.record('evt_1');
  w.unreachable();
  expect((await w.drain()).processed).toBe(0);
  expect(await confirmations()).toEqual(read);
  w.advance(61_000);
  expect((await w.drain()).processed).toBe(0);
  expect(await confirmations()).toEqual(read);
});

test('a missing provider during rollback leaves the original delivery available after redeployment', async () => {
  const w = await world();
  await linkCustomer(w.db, 'stub', 'cus_1');
  await w.record('evt_later');
  for (let i = 0; i < 14; i++) {
    expect((await w.rollback()).processed).toBe(0);
    w.advance(61_000);
  }
  expect(await w.record('evt_later')).toBe('duplicate');
  expect((await w.drain()).processed).toBe(1);
  expect(w.notified).toEqual(['acc_1']);
});

test('a newer event contract cannot be processed as the legacy payload', async () => {
  const w = await world();
  await linkCustomer(w.db, 'stub', 'cus_1');
  const payload = JSON.stringify({
    contractVersion: 2,
    change: { kind: 'subscription', ...CHANGE },
    readAtMs: NOW,
  });
  await recordExternalEvent(w.eventDeps, {
    source: 'billing:stub',
    eventId: 'new',
    orderKey: null,
    payload,
  });
  expect((await w.drain()).processed).toBe(0);
  expect(w.notified).toEqual([]);
  expect(
    await w.db.query(
      sql<{
        status: string;
        attempts: number;
        payload: string;
      }>`SELECT status, attempts, payload FROM sync_engine_external_events`
    )
  ).toEqual([{ status: 'received', attempts: 0, payload }]);
});
