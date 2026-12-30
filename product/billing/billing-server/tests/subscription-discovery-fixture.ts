import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { ensureRecurringOutboxEvents } from '@platform/outbox-shared/recurring';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import {
  isSubscriptionListed,
  isSubscriptionLive,
} from '@platform/payments-shared/precedence';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionListPage,
  SubscriptionListRequest,
  SubscriptionPayment,
  SubscriptionStatus,
} from '@platform/payments-shared/subscription';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { registerCheckoutSettlement } from '@product/billing-server/checkout-settlement-consumer';
import type { DiscoveryLimits } from '@product/billing-server/subscription-discovery-consumer';
import {
  DISCOVERY_LIMITS,
  registerSubscriptionDiscovery,
} from '@product/billing-server/subscription-discovery-consumer';
import { registerSubscriptionRecheck } from '@product/billing-server/subscription-recheck-consumer';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { clientConfigFixture } from './client-config-fixture';

export const DISCOVERY_NOW_MS = Date.parse('2026-12-01T00:00:00.000Z');
export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

type ProviderSubscription = {
  readonly id: string;
  readonly customerId: string;
  readonly accountId: string | null;
  readonly status: SubscriptionStatus;
  readonly periodEndMs: number;
};

const unused = () => Promise.reject(new Error('outside this fixture'));

class ScriptedProvider implements SubscriptionBilling {
  readonly provider = 'stub';
  readonly subscriptions = new Map<string, ProviderSubscription>();
  readonly reads: string[] = [];
  readonly refunded: string[] = [];
  readonly paymentReads: string[] = [];
  readonly unreadableCustomers = new Set<string>();
  payments: SubscriptionPayment[] = [];
  down = false;
  pause: Promise<void> = Promise.resolve();

  startCheckout = unused;
  openPortal = unused;
  cancelSubscription = unused;
  closeCheckouts = unused;
  readPaidCheckout = unused;
  readCallback = unused;

  put(subscription: ProviderSubscription): void {
    this.subscriptions.set(subscription.id, subscription);
  }

  private reachable(): void {
    if (this.down) throw new Error('stub provider: 503');
  }

  private changeOf(subscription: ProviderSubscription): SubscriptionChange {
    return {
      provider: this.provider,
      customerId: subscription.customerId,
      subscriptionId: subscription.id,
      offerPriceKey: 'subscription_monthly',
      subscription: {
        status: subscription.status,
        periodEndMs: subscription.periodEndMs,
        endsAtPeriodEnd: false,
      },
    };
  }

  async listSubscriptions(
    request: SubscriptionListRequest
  ): Promise<SubscriptionListPage> {
    await this.pause;
    this.reachable();
    const live = [...this.subscriptions.values()]
      .filter((subscription) =>
        isSubscriptionListed(
          this.changeOf(subscription).subscription,
          request.endedSinceMs
        )
      )
      .filter(
        (subscription) =>
          request.customerId === null ||
          subscription.customerId === request.customerId
      )
      .filter((subscription) => subscription.id > (request.cursor ?? ''))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const page = live.slice(0, request.limit);
    return {
      subscriptions: page.map((subscription) => ({
        subscriptionId: subscription.id,
        customerId: subscription.customerId,
        accountId: subscription.accountId,
        subscription: this.changeOf(subscription).subscription,
      })),
      cursor: live.length > page.length ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async readSubscription(id: string): Promise<SubscriptionChange | null> {
    this.reachable();
    this.reads.push(id);
    const subscription = this.subscriptions.get(id);
    return subscription === undefined ? null : this.changeOf(subscription);
  }

  async readLiveSubscription(
    customerId: string
  ): Promise<SubscriptionChange | null> {
    this.reachable();
    const live = [...this.subscriptions.values()].find(
      (subscription) =>
        subscription.customerId === customerId &&
        isSubscriptionLive(subscription.status)
    );
    return live === undefined ? null : this.changeOf(live);
  }

  async readPayments(
    customerId: string
  ): Promise<readonly SubscriptionPayment[]> {
    this.reachable();
    this.paymentReads.push(customerId);
    if (this.unreadableCustomers.has(customerId))
      throw new Error(`stub provider: ${customerId} unreadable`);
    return this.payments;
  }

  async refundPayment(id: string): Promise<void> {
    this.reachable();
    this.refunded.push(id);
    this.payments = this.payments.map((payment) =>
      payment.id === id
        ? { ...payment, refundedMinor: payment.amountMinor }
        : payment
    );
  }
}

type Projection = {
  readonly account_id: string | null;
  readonly provider_subscription_id: string;
  readonly status: string;
};

function crashingClient(db: SqlClient, crashAt: { remaining: number }) {
  const crashOnce = <T>(run: () => Promise<T>): Promise<T> => {
    crashAt.remaining -= 1;
    if (crashAt.remaining === 0)
      return Promise.reject(new Error('worker crashed'));
    return run();
  };
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => db.query(query),
    run: (query) => db.run(query),
    transaction: (fn) =>
      db.transaction((tx) =>
        fn({
          ...tx,
          query: (query) => crashOnce(() => tx.query(query)),
          run: (query) => crashOnce(() => tx.run(query)),
        })
      ),
  };
  return client;
}

function worldQueries(db: SqlClient, time: { now: number }) {
  return {
    async openAccount(accountId: string, deleted = false) {
      const at = new Date(time.now).toISOString();
      await db.run(
        sql`INSERT INTO auth_users (id, created_at, updated_at, deleted_at, is_anon, synthetic_at) VALUES (${accountId}, ${at}, ${at}, ${deleted ? at : null}, ${0}, ${null})`
      );
    },
    async linkCustomer(accountId: string, customerId: string) {
      await db.run(
        sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${`billing:stub:${customerId}`}, ${accountId}, ${'billing:stub'}, ${customerId})`
      );
    },
    async projections(): Promise<readonly Projection[]> {
      return await db.query(
        sql<Projection>`SELECT account_id, provider_subscription_id, status FROM billing_subscriptions ORDER BY provider_subscription_id`
      );
    },
    async customerOwner(customerId: string): Promise<string | null> {
      const rows = await db.query(
        sql<{
          user_id: string;
        }>`SELECT user_id FROM auth_external_accounts WHERE provider = ${'billing:stub'} AND external_id = ${customerId}`
      );
      return rows[0]?.user_id ?? null;
    },
    async closeAccount(closure: {
      readonly accountId: string;
      readonly customerId: string;
      readonly subscriptionId: string;
      readonly confirmedAtMs: number;
    }) {
      await db.run(
        sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status) VALUES (${`stub:${closure.subscriptionId}`}, ${closure.accountId}, ${'stub'}, ${closure.subscriptionId}, ${closure.customerId}, ${new Date(closure.confirmedAtMs).toISOString()}, ${'complete'})`
      );
    },
    async evidence(): Promise<readonly string[]> {
      const rows = await db.query(
        sql<{
          payment_id: string;
        }>`SELECT payment_id FROM billing_payment_evidence ORDER BY payment_id`
      );
      return rows.map((row) => row.payment_id);
    },
    async progress() {
      const rows = await db.query(
        sql<{
          cursor: string | null;
          last_full_scan_at: string | null;
          retry_at: string | null;
          failures: number;
        }>`SELECT cursor, last_full_scan_at, retry_at, failures FROM billing_reconciliation_progress WHERE id = ${'stub'}`
      );
      return rows[0] ?? null;
    },
    inTransaction<T>(work: (tx: SqlTx) => Promise<T>): Promise<T> {
      return db.transaction(work);
    },
  };
}

function outboxDrivers(args: {
  readonly db: SqlClient;
  readonly clock: { readonly now: () => number };
  readonly ports: ReturnType<typeof createHarnessAdapters>;
  readonly registry: OutboxConsumerRegistry;
  readonly notified: string[];
}) {
  const { db, clock, ports, registry, notified } = args;
  const drain = async (client: SqlClient = db) => {
    const result = await drainOutbox({
      db: client,
      clock,
      createId: ports.createId,
      registry,
    });
    notified.push(...result.notifyUserIds);
    return result;
  };
  const scheduleTick = () =>
    ensureRecurringOutboxEvents(db, { clock, registry });
  const tick = async (client: SqlClient = db) => {
    await scheduleTick();
    return await drain(client);
  };
  return { drain, scheduleTick, tick };
}

async function openDiscoverySchema(): Promise<SqlClientImplBunSqlite> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...OUTBOX_TABLES,
      clientConfigFixture,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return db;
}

export async function openDiscoveryWorld(
  options: {
    readonly limits?: Partial<DiscoveryLimits>;
    readonly seed?: number;
  } = {}
) {
  const db = await openDiscoverySchema();
  const time = { now: DISCOVERY_NOW_MS };
  const clock = { now: () => time.now };
  const ports = createHarnessAdapters({ seed: options.seed ?? 5 });
  const provider = new ScriptedProvider();
  const providers = createSubscriptionProviders({
    all: [provider],
    checkout: provider.provider,
  });
  const registry = new OutboxConsumerRegistry();
  registerSubscriptionDiscovery(registry, providers, {
    ...DISCOVERY_LIMITS,
    ...options.limits,
  });
  registerCheckoutSettlement(registry, providers);
  registerSubscriptionRecheck(registry, providers);
  await syncOutboxSubscriptions(db, { clock, registry });
  const notified: string[] = [];
  const { drain, scheduleTick, tick } = outboxDrivers({
    db,
    clock,
    ports,
    registry,
    notified,
  });
  return {
    db,
    time,
    clock,
    provider,
    registry,
    notified,
    drain,
    scheduleTick,
    tick,
    crashingAfter: (statements: number) =>
      crashingClient(db, { remaining: statements }),
    async ticksFor(ms: number, everyMs = 5 * MINUTE_MS) {
      const end = time.now + ms;
      const ticks = Math.ceil(ms / everyMs);
      for (let index = 0; index < ticks; index++) {
        time.now = Math.min(end, time.now + everyMs);
        await tick();
      }
    },
    ...worldQueries(db, time),
  };
}

export type DiscoveryWorld = Awaited<ReturnType<typeof openDiscoveryWorld>>;
