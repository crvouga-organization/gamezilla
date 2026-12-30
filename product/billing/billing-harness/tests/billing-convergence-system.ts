import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import {
  syncEngineExternalEvents,
  syncEngineServerSchema,
} from '@platform/sync-engine-shared/tables';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { NotificationGate } from '@platform/test-runtime-shared/notification-policy';
import { createNotificationGate } from '@platform/test-runtime-shared/notification-policy';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import type {
  BillingProviderStorage,
  HarnessBillingProvider,
  HarnessBillingProviders,
} from '@product/test-world-harness/billing';
import {
  harnessSubscriptionBilling,
  openHarnessBillingProviders,
} from '@product/test-world-harness/billing';
import { createHarnessNet } from '@product/test-world-harness/net';
import { HARNESS_NOTIFICATION_CHANNELS } from '@product/test-world-harness/notification-channels';
import { Hono } from 'hono';
import {
  appReconciles,
  billingStep,
  providerRecovers,
  useNotificationPolicy,
} from './billing-convergence-steps';
import { type BillingWorld, SUBSCRIBER_ACCOUNT } from './billing-world';
import { billingOperations } from './billing-world-operations';
import { clientConfigFixture, enableBilling } from './client-config-fixture';

const APP_SERVER = 'server-a';

type Settle = () => Promise<void>;

const settlers = new WeakMap<Session, Settle>();

const PUMP_TURN_LIMIT = 1_000_000;

async function pumpTurn(
  session: Session,
  settle: Settle,
  end: number
): Promise<boolean> {
  const scheduler = session.scheduler.underlying;
  await scheduler.runFor(0);
  await settle();
  const now = scheduler.clock.now();
  const next = scheduler.nextDueAt();
  if (next === null || next === undefined || next > end) return true;
  await scheduler.runFor(Math.max(0, next - now));
  return false;
}

async function pumpUntilQuiet(
  session: Session,
  settle: Settle,
  end: number
): Promise<void> {
  for (let turn = 0; turn < PUMP_TURN_LIMIT; turn++) {
    if (await pumpTurn(session, settle, end)) return;
  }
  throw new Error(
    `billing world: virtual time did not settle within ${String(PUMP_TURN_LIMIT)} turns`
  );
}

async function pump(session: Session, ms: number): Promise<void> {
  const scheduler = session.scheduler.underlying;
  const settle = settlers.get(session) ?? (() => Promise.resolve());
  const end = scheduler.clock.now() + Math.max(0, ms);
  await pumpUntilQuiet(session, settle, end);
  const left = end - scheduler.clock.now();
  if (left > 0) await scheduler.runFor(left);
}

async function openDatabase(): Promise<SqlClient> {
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
  return db;
}

function worldBilling(world: {
  readonly session: Session;
  readonly providers: HarnessBillingProviders;
}): SubscriptionProviders {
  const billing = harnessSubscriptionBilling({
    billing: world.providers,
    net: createHarnessNet(),
    from: APP_SERVER,
    clock: world.session.ports.clock,
  });
  if (billing === null) throw new Error('billing world: no provider');
  return billing;
}

function notifierOf(world: {
  readonly notifications: NotificationGate;
  readonly pushes: string[];
}) {
  return (accountId: string): Promise<void> =>
    world.notifications.notify(
      HARNESS_NOTIFICATION_CHANNELS.serverPush,
      (route) => {
        if (route === 'configured') world.pushes.push(accountId);
      }
    );
}

function routesOf(world: {
  readonly session: Session;
  readonly db: SqlClient;
  readonly notifications: NotificationGate;
  readonly providers: HarnessBillingProviders;
  readonly pushes: string[];
}): Hono {
  const routes = new BillingApp({
    getSqlClient: () => world.db,
    billing: worldBilling(world),
    createId: world.session.ports.createId,
    clock: world.session.ports.clock,
    log: createNoopLogger(),
    notifyUser: notifierOf(world),
  }).build();
  return new Hono().route('/api', routes);
}

function operationsOf(world: {
  readonly session: Session;
  readonly db: SqlClient;
  readonly notifications: NotificationGate;
  readonly providers: HarnessBillingProviders;
  readonly pushes: string[];
}): BillingWorld['operate'] {
  const notify = notifierOf(world);
  return billingOperations({
    accountId: SUBSCRIBER_ACCOUNT,
    db: world.db,
    clock: world.session.ports.clock,
    services: {
      billing: worldBilling(world),
      notifier: () => (accountId) => notify(accountId),
    },
  });
}

function observerOf(provider: HarnessBillingProvider): SubscriptionBilling {
  return createStripeSubscriptionBilling({
    provider: provider.id,
    secretKey: provider.secretKey,
    webhookSecret: provider.webhookSecret,
    offer: provider.offer,
    now: () => provider.now(),
    transport: { origin: provider.origin, fetch: provider.fetch },
  });
}

function providerStorage(session: Session): BillingProviderStorage {
  const db = new Database(':memory:');
  session.onDispose(() => db.close());
  return {
    exec: (sql) => db.run(sql),
    transaction: (fn) => db.transaction(fn)(),
    prepare: (sql) => ({
      run: (...args) => db.query(sql).run(...args),
      all: <T>(...args: SQLQueryBindings[]) =>
        db.query<T, SQLQueryBindings[]>(sql).all(...args),
      get: <T>(...args: SQLQueryBindings[]) =>
        db.query<T, SQLQueryBindings[]>(sql).get(...args) ?? undefined,
    }),
  };
}

async function openBillingWorld(session: Session): Promise<BillingWorld> {
  const db = await openDatabase();
  const notifications = createNotificationGate({
    timers: session.ports.timers,
  });
  const pushes: string[] = [];
  const lifetime = { open: true };
  const toApi = () => (input: RequestInfo | URL, init?: RequestInit) =>
    lifetime.open
      ? Promise.resolve(app.fetch(new Request(input, init)))
      : Promise.resolve(new Response(null, { status: 503 }));
  const providers = await openHarnessBillingProviders({
    openStorage: () => providerStorage(session),
    offer: SUBSCRIPTION_OFFER,
    clock: session.ports.clock,
    timers: session.ports.timers,
    toApi,
    notifications,
  });
  if (providers === null) throw new Error('billing world: no provider');
  const app = routesOf({ session, db, notifications, providers, pushes });
  const provider = providers.checkout();
  settlers.set(session, () => providers.settled());
  session.onDispose(async () => {
    lifetime.open = false;
    notifications.dispose();
    await providers.dispose();
    await db.disconnect();
  });
  return {
    session,
    db,
    notifications,
    providers,
    provider,
    observer: observerOf(provider),
    app,
    operate: operationsOf({ session, db, notifications, providers, pushes }),
    pushes,
    answers: [],
    paidSessions: [],
  };
}

export const billingConvergenceSystem = defineSystem({
  name: 'billing-convergence',
  create: (session) => openBillingWorld(session),
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () =>
        virtualTimeRuntime({
          waitForIdle: (session) => pump(session, 0),
          advanceTime: (session, ms) => pump(session, ms),
        }),
    }),
  ],
  actions: [
    billingStep,
    useNotificationPolicy,
    providerRecovers,
    appReconciles,
  ],
});
