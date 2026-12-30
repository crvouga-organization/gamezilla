import { expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { authExternalAccounts } from '@product/auth-shared/tables';
import {
  BILLING_PRIVACY,
  closeAccountSubscription,
} from '@product/billing-shared/account-privacy';
import {
  BillingSummary,
  billingSummary,
} from '@product/billing-shared/billing-summary-query';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import {
  governingRow,
  rowConfirmationChangesAtMs,
  rowGrantsSubscription,
  rowSubscriptionConfirmation,
  rowSubscriptionLapsesAtMs,
} from '@product/billing-shared/governing-row';
import { mySubscription } from '@product/billing-shared/my-subscription-query';
import { SubscriptionRepository } from '@product/billing-shared/subscription-repository';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';

const day = 86_400_000;
const confirmed = new Date(CASE_NOW_MS).toISOString();
const end = CASE_NOW_MS + day;
const active = {
  status: 'active',
  confirmed_at: confirmed,
  current_period_end: new Date(end).toISOString(),
};
const at = (nowMs: number) => ({
  nowMs,
  graceMs: day * 3,
  confirmedAtMs: null,
});

test('subscription confirmation ages after the paid period and access ends one millisecond after grace', () => {
  const staleAt = end + 2 * day + 1;
  const lapseAt = end + 3 * day + 1;
  for (const status of ['active', 'trialing']) {
    const row = { ...active, status };
    expect(rowSubscriptionConfirmation(row, at(staleAt - 1))).toBe('confirmed');
    expect(rowConfirmationChangesAtMs(row, at(end))).toBe(staleAt);
    expect(rowSubscriptionConfirmation(row, at(staleAt))).toBe('stale');
    expect(rowConfirmationChangesAtMs(row, at(staleAt))).toBe(lapseAt);
    expect(rowSubscriptionLapsesAtMs(row, at(end))).toBe(lapseAt);
    expect(rowGrantsSubscription(row, at(lapseAt - 1))).toBe(true);
    expect(rowGrantsSubscription(row, at(lapseAt))).toBe(false);
    expect(rowSubscriptionConfirmation(row, at(lapseAt))).toBe('unverified');
    expect(rowConfirmationChangesAtMs(row, at(lapseAt))).toBeNull();
    expect(rowSubscriptionLapsesAtMs(row, at(lapseAt))).toBeNull();
    expect(
      rowGrantsSubscription(row, {
        ...at(lapseAt - 1),
        confirmedAtMs: CASE_NOW_MS,
      })
    ).toBe(false);
  }
});

test('paid-through access requires a usable end date after termination and never extends to incomplete subscriptions', () => {
  for (const status of ['ended', 'delinquent']) {
    const row = { ...active, status };
    expect(rowGrantsSubscription(row, at(end))).toBe(true);
    expect(rowGrantsSubscription(row, at(end + 3 * day + 1))).toBe(false);
    expect(
      rowGrantsSubscription({ ...row, current_period_end: 'invalid' }, at(end))
    ).toBe(false);
  }
  expect(
    rowGrantsSubscription({ ...active, status: 'incomplete' }, at(end))
  ).toBe(false);
  for (const row of [null, { ...active, status: 'unsupported' }]) {
    expect(rowGrantsSubscription(row, at(end))).toBe(false);
    expect(rowSubscriptionLapsesAtMs(row, at(end))).toBeNull();
    expect(rowSubscriptionConfirmation(row, at(end))).toBe('unknown');
    expect(rowConfirmationChangesAtMs(row, at(end))).toBeNull();
  }
  expect(
    governingRow([
      { ...active, status: 'ended' },
      { ...active, current_period_end: null },
      active,
    ])
  ).toBe(active);
});

async function fixture() {
  const db = await openConformanceDb([
    ...BILLING_TABLES,
    ...OUTBOX_TABLES,
    authExternalAccounts,
  ]);
  const env = mutationEnvFor('free account', CASE_NOW_MS);
  const links = new CustomerLinks(db);
  const owner = env.actorId;
  const link = (provider: string, customerId: string, accountId = owner) =>
    links.link({
      accountId,
      provider,
      customerId,
      now: () => CASE_NOW_MS,
      createId: env.createId,
    });
  async function insert(
    id: string,
    provider: string,
    status: string,
    accountId = owner
  ) {
    await db.run(sql`INSERT INTO billing_subscriptions
      (id,account_id,provider,provider_subscription_id,status,created_at,updated_at,current_period_end)
      VALUES (${id},${accountId},${provider},${id},${status},${confirmed},${confirmed},${active.current_period_end})`);
  }
  return {
    db,
    env,
    owner,
    links,
    link,
    insert,
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('provider links enforce ownership, preserve the existing customer and support intentional rebind', async () => {
  await using f = await fixture();
  expect(await f.link('stripe', 'first')).toEqual({ kind: 'linked' });
  expect(await f.link('stripe', 'first')).toEqual({ kind: 'linked' });
  expect(await f.link('stripe', 'second')).toEqual({
    kind: 'already',
    customerId: 'first',
  });
  expect(await f.link('stripe', 'first', 'other')).toEqual({ kind: 'taken' });
  expect(await f.link('paddle', 'first', 'other')).toEqual({ kind: 'linked' });
  await f.links.rebind({
    accountId: f.owner,
    provider: 'stripe',
    customerId: 'second',
    now: () => CASE_NOW_MS + 1,
  });
  expect(await f.links.accountOf('stripe', 'first')).toBeNull();
  expect(await f.links.customerOf(f.owner, 'stripe')).toBe('second');
  expect(await f.links.accountOf('stripe', 'second')).toBe(f.owner);
  expect(await f.links.accountOf('paddle', 'first')).toBe('other');
});

test('portal precedence and subscription reads isolate accounts through a provider transition', async () => {
  await using f = await fixture();
  const repo = new SubscriptionRepository(f.db);
  await f.insert('other', 'stripe', 'active', 'someone');
  expect(await repo.governing(f.owner)).toBeNull();
  await f.insert('c', 'stripe', 'active');
  await f.insert('b', 'stripe', 'ended');
  await f.insert('a', 'paddle', 'trialing');
  expect((await repo.governing(f.owner))?.provider).toBe('stripe');
  expect(await repo.unendedSubscriptionIds(f.owner, 'stripe')).toEqual(['c']);
  const db: QueryCtx['db'] = {
    query: (query) => f.db.query(sql<QueryRow>`${query}`),
  };
  const result = await mySubscription.run({ db, env: f.env }, {});
  expect(result['billing_subscriptions']?.map((row) => row['id'])).toEqual([
    'a',
    'b',
    'c',
  ]);
  expect(result['billing_subscriptions']?.[0]).not.toHaveProperty('updated_at');
  await f.db.run(
    sql`UPDATE billing_subscriptions SET deleted_at=${confirmed} WHERE id=${'c'}`
  );
  expect((await repo.governing(f.owner))?.provider).toBe('paddle');
  expect(await repo.unendedSubscriptionIds(f.owner, 'stripe')).toEqual([]);
});

test('withdrawal schedules owned cancellations once and remains pending through the last provider', async () => {
  await using f = await fixture();
  await f.link('stripe', 'cus');
  await f.insert('a', 'stripe', 'active');
  await f.insert('b', 'paddle', 'trialing');
  await f.insert('c', 'paddle', 'active', 'other');
  const ctx = { tx: wrapMutationDb(f.db, f.env).tx, env: f.env };
  expect(await BILLING_PRIVACY.withdrawalStatus?.(ctx)).toBe('complete');
  await BILLING_PRIVACY.withdraw(ctx);
  await BILLING_PRIVACY.withdraw(ctx);
  expect(await BILLING_PRIVACY.withdrawalStatus?.(ctx)).toBe('pending');
  const events = await f.db.query(
    sql<{
      payload: string;
    }>`SELECT payload FROM outbox_events WHERE type=${closeAccountSubscription.type}`
  );
  const payloads = events.map(({ payload }) => JSON.parse(payload));
  expect(payloads.every(closeAccountSubscription.validatePayload)).toBe(true);
  expect(payloads).toHaveLength(2);
  expect(payloads).toContainEqual({
    accountId: f.owner,
    provider: 'stripe',
    subscriptionId: 'a',
    customerId: 'cus',
  });
  expect(payloads).toContainEqual({
    accountId: f.owner,
    provider: 'paddle',
    subscriptionId: 'b',
    customerId: null,
  });
  const repo = new SubscriptionRepository(f.db);
  expect(await repo.governing(f.owner)).toBeNull();
  expect((await repo.governing('other'))?.status).toBe('active');
  for (const id of ['a', 'b']) {
    await f.db.run(
      sql`UPDATE billing_account_closures SET cancellation_status=${'complete'} WHERE subscription_id=${id}`
    );
    expect(await BILLING_PRIVACY.withdrawalStatus?.(ctx)).toBe(
      id === 'b' ? 'complete' : 'pending'
    );
  }
});

test('billing summary prewarms private results and invalidates on provider and materialized changes', () => {
  const { entryChannel, prewarm } = billingSummary;
  if (!entryChannel || !prewarm)
    throw new Error('Missing automatic billing summary refresh');
  for (const actorId of ['buyer', 'other']) {
    const params = prewarm({ actorId });
    expect(params).toEqual({});
    if (params === null) throw new Error('No billing query to prewarm');
    expect(entryChannel(params, { actorId })).toEqual([`user:${actorId}`]);
  }
  expect(billingSummary.sources).toEqual([
    'billing_subscriptions',
    'external:billing',
  ]);
  expect(billingSummary.staleAfterMs).toBe(60_000);
  expect(billingSummary.retention).toBe('essential');
  expect(
    BillingSummary.safeParse({ subscription: null, confirmedBy: 'provider' })
      .success
  ).toBe(true);
  expect(
    BillingSummary.safeParse({ subscription: null, confirmedBy: 'client' })
      .success
  ).toBe(false);
});

test('an oversized shared subscription read refreshes the account projection without exposing internal update timestamps', async () => {
  await using f = await fixture();
  await f.insert('own', 'alpha', 'active');
  await f.insert('other', 'alpha', 'active', 'someone');
  let reads = 0;
  const db: QueryCtx['db'] = {
    query: async (query) => {
      reads++;
      if (reads === 1)
        return Array.from({ length: 51 }, (_, i) => ({ id: `cached-${i}` }));
      return f.db.query(sql<QueryRow>`${query}`);
    },
  };
  const result = await mySubscription.run({ db, env: f.env }, {});
  expect(reads).toBe(2);
  const rows = result['billing_subscriptions'];
  expect(rows).toHaveLength(1);
  expect(rows?.[0]).toMatchObject({ id: 'own', account_id: f.owner });
  expect(rows?.[0]).not.toHaveProperty('updated_at');
});
