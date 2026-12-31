import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { readProviders } from '../src/provider-record';
import { payAt, startCheckout } from '../src/subscription-actions';
import {
  ACCOUNTS,
  passTime,
  type SubscriptionWorld,
  startSubscription,
} from '../src/subscription-world';

const { ann, ben } = ACCOUNTS;
const DAY_MS = 86_400_000;

async function afterPayment(
  run: (
    world: SubscriptionWorld,
    paid: { sessionId: string; provider: string }
  ) => Promise<void>
) {
  const session = await virtualTimeRuntime({
    startTime: 1_700_000_000_000,
  }).open('billing');
  try {
    const world = await startSubscription(session, {});
    await startCheckout(world, 'ann');
    const page = present(world.pages[0], 'Ann has a checkout page');
    await payAt(world, page);
    expect(page.paid).toBe(true);
    await world.notices.collect();
    await run(world, { sessionId: page.session, provider: page.provider });
  } finally {
    await session.dispose();
  }
}

test('an unreachable provider cannot confirm a new checkout, a paid return or a subscription refresh', async () => {
  await afterPayment(async ({ server, calls, nodes }, paid) => {
    calls.down.add(nodes.checkout().netNode);
    const unavailable = {
      kind: 'refused',
      why: 'provider_unavailable',
    } as const;
    expect(await server.startCheckout(ben)).toEqual(unavailable);
    expect(await server.comeBack(ann, paid)).toEqual(unavailable);
    expect(await server.openBilling(ann)).toEqual(unavailable);
    expect(await server.grants(ann)).toBe(false);

    calls.down.clear();
    const confirmed = { kind: 'done', url: null, confirmed: true } as const;
    expect(await server.comeBack(ann, paid)).toEqual(confirmed);
    expect(await server.openBilling(ann)).toEqual(confirmed);
    expect(await server.grants(ann)).toBe(true);
    expect(await server.startCheckout(ben)).toMatchObject({
      kind: 'done',
      url: expect.any(String),
    });
  });
});

type Row = Record<string, unknown>;

async function stored({ db }: SubscriptionWorld) {
  return {
    subscriptions: await db.query(
      sql<Row>`SELECT * FROM billing_subscriptions ORDER BY id`
    ),
    payments: await db.query(
      sql<Row>`SELECT * FROM billing_payment_evidence ORDER BY id`
    ),
    notices: await db.query(
      sql<Row>`SELECT event_id, status, attempts FROM sync_engine_external_events ORDER BY id`
    ),
  };
}

test('old subscription and payment notices leave the renewed subscription and the original charge intact', async () => {
  await afterPayment(async (world) => {
    const { notices, nodes } = world;
    const created = present(notices.waiting[0], 'new subscription');
    expect(await notices.deliver(created)).toBe(true);
    notices.held = true;
    await passTime(world, 9 * DAY_MS);
    const charge = present(
      notices.waiting.find((notice) => notice.type === 'charge.succeeded'),
      'renewal charge'
    );
    for (const notice of [...notices.waiting])
      expect(await notices.deliver(notice)).toBe(true);
    const paid = present(
      (await readProviders(nodes)).charges[0],
      'captured payment'
    );
    const before = await stored(world);
    expect(before.subscriptions).toMatchObject([
      { account_id: ann, status: 'active' },
    ]);
    expect(before.payments).toMatchObject([
      {
        account_id: ann,
        payment_id: paid.id,
        amount_minor: paid.amount,
        refunded_minor: 0,
      },
    ]);
    for (const notice of [created, charge]) {
      expect(await notices.deliver(notice)).toBe(true);
      expect(await stored(world)).toEqual(before);
    }
  });
});

test('a duplicate can finish another accepted notice, using the latest provider state', async () => {
  await afterPayment(async (world) => {
    const { calls, nodes, notices, session } = world;
    const { stripe } = nodes.checkout();
    const created = present(notices.waiting[0], 'new subscription');
    const id = present(created.about, 'subscription id');
    expect(await notices.deliver(created)).toBe(true);
    await stripe.subscriptions.update(id, { cancel_at_period_end: true });
    await notices.collect();
    const update = present(notices.waiting[0], 'scheduled cancellation');
    const reconciliationRead = 3;
    calls.expect({ kind: 'refused', at: reconciliationRead });
    expect(await notices.deliver(update)).toBe(true);
    const pending = await stored(world);
    expect(pending.notices).toContainEqual({
      event_id: update.id,
      status: 'received',
      attempts: 1,
    });
    expect(pending.subscriptions).toMatchObject([
      { status: 'trialing', cancel_at_period_end: 1 },
    ]);

    await stripe.subscriptions.cancel(id);
    await session.advanceTime(60_000);
    expect(await notices.deliver(created)).toBe(true);
    const after = await stored(world);
    expect(after.notices).toHaveLength(2);
    expect(after.notices).toContainEqual({
      event_id: created.id,
      status: 'processed',
      attempts: 1,
    });
    expect(after.notices).toContainEqual({
      event_id: update.id,
      status: 'processed',
      attempts: 2,
    });
    expect(after.subscriptions).toMatchObject([
      { account_id: ann, provider_subscription_id: id, status: 'ended' },
    ]);
    expect(after.payments).toEqual(pending.payments);
  });
});
