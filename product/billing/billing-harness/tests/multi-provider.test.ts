import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { FakePaddle } from '@platform/payments-paddle-harness/fake-paddle';
import { PaddleSubscriptionBilling } from '@platform/payments-paddle-shared/paddle-subscription';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { StripeTestMode } from '@platform/payments-stripe-harness/stripe-test-mode';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { OperationFault } from '@platform/sync-engine-server/operation-errors';
import {
  syncEngineExternalEvents,
  syncEngineServerSchema,
} from '@platform/sync-engine-shared/tables';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { checkoutExecutor } from '@product/billing-server/checkout-executor';
import { portalExecutor } from '@product/billing-server/portal-executor';
import { confirmReturnExecutor } from '@product/billing-server/subscription-sync-executors';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { Hono } from 'hono';
import { clientConfigFixture, enableBilling } from './client-config-fixture';

const NOW = Date.parse('2026-09-21T12:00:00.000Z');
const DAY = 86_400_000;
const RETURN = 'https://app.test/more/billing';

type ProviderId = 'stripe' | 'paddle';

class TwoProviders {
  readonly stripe = new StripeTestMode({ nowMs: NOW });
  readonly paddle = new FakePaddle();
  readonly adapters: Readonly<Record<ProviderId, SubscriptionBilling>>;
  checkoutAt: ProviderId = 'stripe';
  private seq = 0;

  constructor(readonly db: SqlClient) {
    for (const spec of Object.values(SUBSCRIPTION_OFFER.prices)) {
      this.paddle.seedPrice(spec.catalogPriceId);
    }
    this.adapters = {
      stripe: createStripeSubscriptionBilling({
        secretKey: this.stripe.secretKey,
        webhookSecret: this.stripe.webhookSecret,
        offer: SUBSCRIPTION_OFFER,
        now: () => NOW,
        transport: { origin: this.stripe.origin, fetch: this.stripe.fetch },
      }),
      paddle: new PaddleSubscriptionBilling({
        apiKey: this.paddle.apiKey,
        webhookSecret: this.paddle.webhookSecret,
        offer: SUBSCRIPTION_OFFER,
        now: () => NOW,
        fetch: this.paddle.fetch,
        origin: this.paddle.origin,
      }),
    };
  }

  private app(configured: readonly ProviderId[]): Hono {
    const inner = new BillingApp({
      getSqlClient: () => this.db,
      billing: createSubscriptionProviders({
        all: configured.map((id) => this.adapters[id]),
        checkout: this.checkoutAt,
      }),
      createId: () => {
        this.seq += 1;
        return `id-${String(this.seq)}`;
      },
      clock: { now: () => NOW },
      log: createNoopLogger(),
      notifyUser: () => Promise.resolve(),
    }).build();
    return new Hono().route('/', inner);
  }

  async signUp(accountId: string): Promise<void> {
    await new ExternalAccountRepository(this.db).upsertExternalAccount({
      userId: accountId,
      provider: 'idp',
      externalId: `idp-${accountId}`,
      metadata: { email: `${accountId}@people.test` },
      now: () => NOW,
      createId: () => `idp-link-${accountId}`,
    });
  }

  async checkout(accountId: string): Promise<number> {
    const executor = checkoutExecutor({
      billing: createSubscriptionProviders({
        all: [this.adapters.stripe, this.adapters.paddle],
        checkout: this.checkoutAt,
      }),
      notifier: () => () => Promise.resolve(),
    });
    try {
      await executor.execute(
        {
          db: this.db,
          sql: this.db,
          blobs: {
            open: () => Promise.reject(new Error('no blobs')),
            bytes: () => Promise.reject(new Error('no blobs')),
          },
          env: {
            actorId: accountId,
            deviceId: 'device',
            accountId,
            isAnon: false,
            now: () => new Date(NOW),
          },
          operation: {
            id: `checkout-${accountId}`,
            attempt: 1,
            idempotencyKey: `checkout-${accountId}`,
            step: (key, effect) => effect.run(`checkout-${accountId}:${key}`),
          },
        },
        { returnUrl: RETURN }
      );
      return 200;
    } catch (error) {
      if (!(error instanceof OperationFault)) throw error;
      const { failure } = error;
      if (failure.kind !== 'rejected') throw error;
      return failure.code === 'provider_unavailable' ? 503 : 409;
    }
  }

  async deliver(
    path: string,
    delivery: { readonly headers: Headers; readonly rawBody: string },
    configured: readonly ProviderId[] = ['stripe', 'paddle']
  ): Promise<number> {
    const res = await this.app(configured).request(
      `/billing/callback/${path}`,
      { method: 'POST', headers: delivery.headers, body: delivery.rawBody }
    );
    return res.status;
  }

  async customerOf(accountId: string, provider: ProviderId) {
    const rows = await this.db.query(sql<{ external_id: string }>`
      SELECT external_id FROM auth_external_accounts
      WHERE user_id = ${accountId} AND provider = ${`billing:${provider}`}`);
    return rows[0]?.external_id ?? null;
  }

  async subscriptionRows(accountId: string): Promise<number> {
    const rows = await this.db.query(sql<{ provider: string }>`
      SELECT provider FROM billing_subscriptions
      WHERE account_id = ${accountId} AND deleted_at IS NULL`);
    return rows.length;
  }

  async joinAt(
    provider: ProviderId,
    accountId: string,
    status: 'trialing' | 'active' = 'trialing'
  ): Promise<string> {
    const customer = await this.customerOf(accountId, provider);
    if (customer === null) throw new Error(`${accountId} never checked out`);
    this.seq += 1;
    const id = `sub_${provider}_${String(this.seq)}`;
    await this.set(provider, id, customer, status);
    expect(await this.announce(provider, id)).toBe(200);
    return id;
  }

  async set(
    provider: ProviderId,
    id: string,
    customer: string,
    status: 'trialing' | 'active' | 'ended'
  ): Promise<void> {
    const periodEndMs = NOW + 20 * DAY;
    if (provider === 'stripe') {
      await this.stripe.putSubscription({
        id,
        customer,
        status: status === 'ended' ? 'canceled' : status,
        cancelAtPeriodEnd: false,
        currentPeriodEndS: periodEndMs / 1000,
        endedAtS: status === 'ended' ? NOW / 1000 : null,
        lookupKey: 'subscription_monthly',
      });
      return;
    }
    this.paddle.setSubscription({
      id,
      customerId: customer,
      status: status === 'ended' ? 'canceled' : status,
      periodEndMs: status === 'ended' ? null : periodEndMs,
      scheduledChange: null,
      canceledAtMs: status === 'ended' ? NOW : null,
      pausedAtMs: null,
      catalogPriceId: 'subscription_monthly',
    });
  }

  async delivery(
    provider: ProviderId,
    id: string,
    kind: 'changed' | 'ended'
  ): Promise<{ readonly headers: Headers; readonly rawBody: string }> {
    return provider === 'stripe'
      ? await this.stripe.webhook({
          type:
            kind === 'ended'
              ? 'customer.subscription.deleted'
              : 'customer.subscription.updated',
          subscriptionId: id,
          timestampS: NOW / 1000,
        })
      : this.paddle.webhook({
          eventType:
            kind === 'ended' ? 'subscription.canceled' : 'subscription.updated',
          subscriptionId: id,
          timestampS: NOW / 1000,
        });
  }

  async announce(provider: ProviderId, id: string): Promise<number> {
    return await this.deliver(
      provider,
      await this.delivery(provider, id, 'changed')
    );
  }

  async end(provider: ProviderId, id: string): Promise<void> {
    const customer =
      provider === 'stripe'
        ? await this.stripe.stripe.subscriptions
            .retrieve(id)
            .then((s) =>
              typeof s.customer === 'string' ? s.customer : s.customer.id
            )
        : this.paddle.subscription(id)?.customerId;
    if (customer === undefined) throw new Error(`no ${provider} ${id}`);
    await this.set(provider, id, customer, 'ended');
    const ended = await this.delivery(provider, id, 'ended');
    expect(await this.deliver(provider, ended)).toBe(200);
  }
}

async function openTwoProviders(): Promise<TwoProviders> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...OUTBOX_TABLES,
      syncEngineExternalEvents,
      clientConfigFixture,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await enableBilling(db);
  const two = new TwoProviders(db);
  await two.stripe.seedPrices(
    Object.values(SUBSCRIPTION_OFFER.prices).map((s) => s.catalogPriceId)
  );
  for (const account of ['ada', 'bo']) await two.signUp(account);
  return two;
}

describe('checkout across providers', () => {
  test('a checkout mints a customer only at the provider taking checkouts', async () => {
    const two = await openTwoProviders();
    two.checkoutAt = 'paddle';
    expect(await two.checkout('bo')).toBe(200);
    expect(await two.customerOf('bo', 'paddle')).not.toBeNull();
    expect(await two.customerOf('bo', 'stripe')).toBeNull();
  });

  test('a second checkout is refused while a subscription is live at another provider', async () => {
    const two = await openTwoProviders();
    await two.checkout('ada');
    await two.joinAt('stripe', 'ada');
    two.checkoutAt = 'paddle';
    expect(await two.checkout('ada')).toBe(409);
    expect(two.paddle.transactions).toHaveLength(0);
  });

  test('a person checking out again at a provider is the same customer there', async () => {
    // regression: subscription-callback-payment-read
    const two = await openTwoProviders();
    await two.checkout('ada');
    const atStripe = await two.customerOf('ada', 'stripe');
    if (atStripe === null) throw new Error('ada has no Stripe customer');
    await two.end('stripe', await two.joinAt('stripe', 'ada', 'active'));
    two.checkoutAt = 'paddle';
    await two.checkout('ada');
    await two.end('paddle', await two.joinAt('paddle', 'ada', 'active'));
    two.checkoutAt = 'stripe';
    expect(await two.checkout('ada')).toBe(200);
    expect(await two.customerOf('ada', 'stripe')).toBe(atStripe);
    const customers = await two.stripe.stripe.customers.list();
    expect(customers.data.map((c) => c.id)).toEqual([atStripe]);
    const checkouts = await two.stripe.stripe.checkout.sessions.list();
    expect(checkouts.data.map((c) => [c.customer, c.status])).toEqual([
      [atStripe, 'open'],
      [atStripe, 'expired'],
    ]);
  });
});

describe('deliveries reach only their own provider', () => {
  test('a delivery posted to another provider’s path is unverified', async () => {
    const two = await openTwoProviders();
    await two.checkout('ada');
    const id = await two.joinAt('stripe', 'ada');
    const stripeDelivery = await two.delivery('stripe', id, 'changed');
    expect(await two.deliver('paddle', stripeDelivery)).toBe(400);
  });

  test('a provider that is not configured has no callback route', async () => {
    const two = await openTwoProviders();
    const delivery = two.paddle.webhook({
      eventType: 'subscription.updated',
      subscriptionId: 'sub_x',
      timestampS: NOW / 1000,
    });
    expect(await two.deliver('paddle', delivery, ['stripe'])).toBe(404);
    expect(await two.deliver('mystery', delivery)).toBe(404);
  });

  test('a customer id is only looked up among its own provider’s customers', async () => {
    const two = await openTwoProviders();
    await two.checkout('ada');
    const adaAtStripe = await two.customerOf('ada', 'stripe');
    if (adaAtStripe === null) throw new Error('ada has no Stripe customer');
    await two.set('paddle', 'sub_collide', adaAtStripe, 'active');
    expect(await two.announce('paddle', 'sub_collide')).toBe(200);
    expect(await two.subscriptionRows('ada')).toBe(0);
  });
});

function makeRoutingCtx(
  db: SqlClientImplEmulatesSqlite,
  accountId: string,
  opId: string
) {
  return {
    db,
    sql: db,
    blobs: {
      open: () => Promise.reject(new Error('no blobs')),
      bytes: () => Promise.reject(new Error('no blobs')),
    },
    env: {
      actorId: accountId,
      deviceId: `dev-${accountId}`,
      accountId,
      isAnon: false,
      now: () => new Date(NOW),
    },
    operation: {
      id: opId,
      attempt: 1,
      idempotencyKey: opId,
      step: <T>(key: string, effect: { run: (k: string) => Promise<T> }) =>
        effect.run(`${opId}:${key}`),
    },
  };
}

async function setupMultiStripeRoutingWorld() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...OUTBOX_TABLES,
      syncEngineExternalEvents,
      clientConfigFixture,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await enableBilling(db);
  const nowIso = new Date(NOW).toISOString();
  await db.run(sql`
    INSERT INTO auth_users (id, is_anon, synthetic_at, created_at, updated_at, deleted_at)
    VALUES
      (${'human'}, ${0}, ${null}, ${nowIso}, ${nowIso}, ${null}),
      (${'synthetic-bot'}, ${0}, ${nowIso}, ${nowIso}, ${nowIso}, ${null})
  `);
  const liveStripe = new StripeTestMode({ nowMs: NOW });
  const testStripe = new StripeTestMode({ nowMs: NOW });
  const lookupKeys = Object.values(SUBSCRIPTION_OFFER.prices).map(
    (s) => s.catalogPriceId
  );
  await liveStripe.seedPrices(lookupKeys);
  await testStripe.seedPrices(lookupKeys);
  const adapterFor = (provider: string, stripe: StripeTestMode) =>
    createStripeSubscriptionBilling({
      provider,
      secretKey: stripe.secretKey,
      webhookSecret: stripe.webhookSecret,
      offer: SUBSCRIPTION_OFFER,
      now: () => NOW,
      transport: { origin: stripe.origin, fetch: stripe.fetch },
    });
  const services = {
    billing: createSubscriptionProviders({
      all: [
        adapterFor('stripe', liveStripe),
        adapterFor('stripe-test', testStripe),
      ],
      checkout: 'stripe',
      testCheckout: 'stripe-test',
      requireTestCheckoutForSynthetic: true,
    }),
    notifier: () => () => Promise.resolve(),
  };
  return {
    db,
    liveStripe,
    testStripe,
    services,
    makeCtx: (accountId: string, opId: string) =>
      makeRoutingCtx(db, accountId, opId),
  };
}

test('permission-based routing across multiple Stripe instances routes synthetic accounts to stripe-test and regular accounts to live stripe', async () => {
  const { db, liveStripe, testStripe, services, makeCtx } =
    await setupMultiStripeRoutingWorld();
  try {
    const synOut = await checkoutExecutor(services).execute(
      makeCtx('synthetic-bot', 'op-syn-checkout'),
      { returnUrl: RETURN }
    );
    expect('requiresAction' in synOut && synOut.result.provider).toBe(
      'stripe-test'
    );
    expect((await liveStripe.stripe.customers.list()).data).toHaveLength(0);
    expect((await testStripe.stripe.customers.list()).data).toHaveLength(1);

    const synSession = (await testStripe.stripe.checkout.sessions.list())
      .data[0];
    if (!synSession) throw new Error('expected test stripe checkout session');
    await testStripe.completeCheckout(synSession.id);
    const synConfirm = await confirmReturnExecutor(services).execute(
      makeCtx('synthetic-bot', 'op-syn-confirm'),
      { sessionId: synSession.id }
    );
    expect(synConfirm).toEqual({ confirmed: true });

    const synPortal = await portalExecutor(services).execute(
      makeCtx('synthetic-bot', 'op-syn-portal'),
      { returnUrl: RETURN }
    );
    expect('requiresAction' in synPortal && synPortal.result.provider).toBe(
      'stripe-test'
    );

    const humanOut = await checkoutExecutor(services).execute(
      makeCtx('human', 'op-human-checkout'),
      { returnUrl: RETURN }
    );
    expect('requiresAction' in humanOut && humanOut.result.provider).toBe(
      'stripe'
    );
    expect((await liveStripe.stripe.customers.list()).data).toHaveLength(1);

    await expect(
      confirmReturnExecutor(services).execute(
        makeCtx('human', 'op-human-spoof'),
        { sessionId: synSession.id, provider: 'stripe-test' }
      )
    ).rejects.toThrow();
  } finally {
    await db.disconnect();
  }
});
