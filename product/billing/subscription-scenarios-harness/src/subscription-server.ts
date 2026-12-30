import { registerTables } from '@platform/db-schema-shared/register-tables';
import { setDefaultLogLevel } from '@platform/logger-shared/logger';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { ensureRecurringOutboxEvents } from '@platform/outbox-shared/recurring';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { HarnessSqliteBundle } from '@platform/sync-engine-harness/open-harness-sqlite';
import { openHarnessSqliteServer } from '@platform/sync-engine-harness/open-harness-sqlite';
import { processExternalEvents } from '@platform/sync-engine-server/external-events';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { accountSyncActor } from '@product/auth-shared/auth-context';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import {
  BILLING_EVENT_SOURCE_PREFIX,
  billingEventHandler,
} from '@product/billing-server/billing-event-handler';
import { billingSummaryRunner } from '@product/billing-server/billing-summary-runner';
import { checkoutExecutor } from '@product/billing-server/checkout-executor';
import { registerCheckoutSettlement } from '@product/billing-server/checkout-settlement-consumer';
import { registerPaymentAccessCheck } from '@product/billing-server/payment-access-consumer';
import { registerSubscriptionDiscovery } from '@product/billing-server/subscription-discovery-consumer';
import { registerSubscriptionRecheck } from '@product/billing-server/subscription-recheck-consumer';
import { registerSubscriptionShown } from '@product/billing-server/subscription-shown';
import {
  confirmReturnExecutor,
  refreshExecutor,
} from '@product/billing-server/subscription-sync-executors';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { readAccess } from '@product/permissions-shared/read-access';
import type { HarnessBillingProviders } from '@product/test-world-harness/billing';
import { harnessSubscriptionBilling } from '@product/test-world-harness/billing';
import type { HarnessNet } from '@product/test-world-harness/net';
import { createHarnessNet } from '@product/test-world-harness/net';

type Hop = Parameters<HarnessNet['wrapHop']>[2];

export type ProviderHop = (to: string, inner: Hop) => Hop;

export type Answer =
  | {
      readonly kind: 'done';
      readonly url: string | null;
      readonly confirmed: boolean;
    }
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'failed' };

const RETURN_URL = 'https://app.test/more/billing';

const EPOCH = '2020-01-01T00:00:00.000Z';

const SILENT = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => SILENT,
};

export type SubscriptionDatabase = HarnessSqliteBundle['sqlClient'];

export async function openSubscriptionDatabase(
  session: Session,
  accounts: readonly string[]
): Promise<SubscriptionDatabase> {
  const { sqlClient: db, close } = await openHarnessSqliteServer({
    domainSchema: registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...OUTBOX_TABLES,
      ...CLIENT_CONFIG_TABLES,
    ]),
    cacheTableNames: [],
  });
  session.onDispose(close);
  await db.run(sql`
    INSERT INTO client_config (id, value, created_at, updated_at, deleted_at)
    VALUES ('billing_enabled', 'true', ${EPOCH}, ${EPOCH}, NULL)`);
  const people = new ExternalAccountRepository(db);
  const { clock, createId } = session.ports;
  for (const userId of accounts)
    await people.insertUser({ userId, now: () => clock.now(), createId });
  return db;
}

function billingOf(
  billing: HarnessBillingProviders,
  now: () => number,
  hop: ProviderHop
) {
  const net = createHarnessNet();
  const providers = harnessSubscriptionBilling({
    billing,
    net: { ...net, wrapHop: (_from, to, inner) => hop(to, inner) },
    from: 'server',
    clock: { now },
  });
  if (providers === null) throw new Error('no payment provider is open');
  return providers;
}

function backgroundWork(providers: ReturnType<typeof billingOf>) {
  const registry = new OutboxConsumerRegistry();
  registerSubscriptionRecheck(registry, providers);
  registerSubscriptionDiscovery(registry, providers);
  registerCheckoutSettlement(registry, providers);
  registerPaymentAccessCheck(registry);
  registerSubscriptionShown(registry);
  return registry;
}

function failureOf(error: unknown): Answer {
  if (typeof error !== 'object' || error === null || !('failure' in error))
    return { kind: 'failed' };
  const { failure } = error;
  if (typeof failure !== 'object' || failure === null || !('code' in failure))
    return { kind: 'failed' };
  return { kind: 'refused', why: String(failure.code) };
}

async function answered(work: () => Promise<unknown>): Promise<Answer> {
  try {
    const text = JSON.stringify(await work()) ?? '';
    return {
      kind: 'done',
      url: /"url":"([^"]+)"/.exec(text)?.[1] ?? null,
      confirmed: text.includes('"confirmed":true'),
    };
  } catch (error) {
    return failureOf(error);
  }
}

export function deviceOf(accountId: string) {
  return accountSyncActor({ accountId, deviceId: 'device' });
}

export function readerOf(db: SubscriptionDatabase) {
  return {
    query: (query: Sql<unknown>) =>
      db.query(sql<Record<string, unknown>>`${query}`),
  };
}

const NO_FILES = {
  open: () => Promise.reject(new Error('no files here')),
  bytes: () => Promise.reject(new Error('no files here')),
};

type ServerArgs = {
  readonly session: Session;
  readonly db: SubscriptionDatabase;
  readonly served: SubscriptionDatabase;
  readonly nodes: HarnessBillingProviders;
  readonly now: () => number;
  readonly hop: ProviderHop;
};

function operations(
  { served, now }: ServerArgs,
  providers: ReturnType<typeof billingOf>
) {
  const services = {
    billing: providers,
    notifier: () => () => Promise.resolve(),
  };
  const checkout = checkoutExecutor(services);
  const confirm = confirmReturnExecutor(services);
  const refresh = refreshExecutor(services);
  const requests = { count: 0 };
  const contextOf = (account: string) => {
    requests.count += 1;
    const id = `operation-${String(requests.count)}`;
    return {
      db: served,
      sql: served,
      env: { ...deviceOf(account), now: () => new Date(now()) },
      blobs: NO_FILES,
      operation: {
        id,
        attempt: 1,
        idempotencyKey: id,
        step: <T>(
          key: string,
          effect: { readonly run: (key: string) => Promise<T> }
        ) => effect.run(`${id}:${key}`),
      },
    };
  };
  return {
    startCheckout: (account: string) =>
      answered(() =>
        checkout.execute(contextOf(account), { returnUrl: RETURN_URL })
      ),
    comeBack: (
      account: string,
      paid: { readonly sessionId: string; readonly provider: string }
    ) => answered(() => confirm.execute(contextOf(account), paid)),
    openBilling: (account: string) =>
      answered(() => refresh.execute(contextOf(account), {})),
  };
}

function reads(args: ServerArgs) {
  const { db, now, nodes } = args;
  const providers = billingOf(nodes, now, (_to, inner) => inner);
  const summary = billingSummaryRunner(() => providers);
  return {
    grants: async (account: string): Promise<boolean> => {
      const { facts } = await readAccess(db, deviceOf(account), now());
      return facts['entitlement'] === 'active';
    },
    shows: async (account: string) => {
      const answer = await summary.compose(
        {
          db: readerOf(db),
          env: { ...deviceOf(account), now: () => new Date(now()) },
          external: {
            read: async (_what, load) => ({
              value: await load(),
              asOfMs: now(),
              origin: 'provider',
            }),
            invalidate: () => undefined,
          },
        },
        {}
      );
      return 'subscription' in answer ? answer.subscription : null;
    },
  };
}

export async function openSubscriptionServer(args: ServerArgs) {
  const { db, served, nodes, now, session } = args;
  setDefaultLogLevel('silent');
  const { createId } = session.ports;
  const clock = { now };
  const providers = billingOf(nodes, now, args.hop);
  const deps = {
    getSqlClient: () => served,
    billing: providers,
    createId,
    clock,
    log: SILENT,
    notifyUser: () => Promise.resolve(),
  };
  const app = new BillingApp(deps).build();
  app.onError(() => new Response(null, { status: 500 }));
  const registry = backgroundWork(providers);
  await syncOutboxSubscriptions(db, { clock, registry });
  return {
    ...operations(args, providers),
    receive: async (provider: string, init: RequestInit): Promise<number> =>
      (await app.request(`/billing/callback/${provider}`, init)).status,
    work: async (): Promise<void> => {
      await ensureRecurringOutboxEvents(served, { clock, registry });
      await drainOutbox({ db: served, clock, createId, registry });
      for (const { id } of nodes.all())
        await processExternalEvents(
          { db: served, now, createId },
          `${BILLING_EVENT_SOURCE_PREFIX}${id}`,
          billingEventHandler(deps)
        );
    },
    ...reads(args),
  };
}

export type SubscriptionServer = Awaited<
  ReturnType<typeof openSubscriptionServer>
>;
