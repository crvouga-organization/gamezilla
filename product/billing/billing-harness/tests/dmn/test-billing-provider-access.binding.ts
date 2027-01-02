import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { bindDecisions } from '@platform/dmn-shared/registry';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { checkoutExecutor } from '@product/billing-server/checkout-executor';
import { capabilityKey } from '@product/permissions-shared/capabilities';
import { decideForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { clientConfigFixture, enableBilling } from '../client-config-fixture';
import { BILLING_ROUTE_TABLES } from './billing-routes';

const NOW_MS = Date.parse('2027-01-01T12:00:00.000Z');

function providerStub(id: string): SubscriptionBilling {
  const unused = () => Promise.reject(new Error('unused'));
  return {
    provider: id,
    cancelSubscription: unused,
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
    refundPayment: unused,
    startCheckout: async (input) => ({
      kind: 'checkout',
      customerId: input.customerId ?? `cus_${id}`,
      url: `https://${id}.test/pay`,
    }),
    openPortal: unused,
    readCallback: unused,
    readSubscription: unused,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: unused,
  };
}

function identityFor(kind: string) {
  return {
    actorId: 'acc-1',
    accountId: kind === 'guest' ? null : 'acc-1',
    isAnon: kind === 'guest',
    synthetic: kind === 'synthetic account',
  };
}

async function openBillingDb(billingEnabled: boolean) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...BILLING_ROUTE_TABLES, clientConfigFixture])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  if (billingEnabled) await enableBilling(db);
  return db;
}

bindDecisions({
  spec: 'test-billing-provider-access',
  layers: {
    'application decision': {
      async decide(input) {
        const db = await openBillingDb(input['payments are offered'] === 'yes');
        try {
          const key = capabilityKey(String(input['what they want to do']));
          if (key !== PERMISSION.billingUseTestProvider) {
            throw new Error(`Unexpected test billing capability: ${key}`);
          }
          const decision = await decideForActor(db, {
            identity: identityFor(String(input['account kind'])),
            key,
            nowMs: NOW_MS,
            clientAtMs: NOW_MS,
          });
          return {
            answer: decision.allowed ? 'yes' : 'no',
            reason: decision.allowed ? 'none' : 'permission required',
          };
        } finally {
          await db.disconnect();
        }
      },
    },
    'server enforcement': {
      observes: ['answer'],
      async decide(input) {
        const kind = String(input['account kind']);
        if (kind === 'guest') return { answer: 'no' };
        const db = await openBillingDb(input['payments are offered'] === 'yes');
        try {
          const executor = checkoutExecutor({
            billing: createSubscriptionProviders({
              all: [providerStub('stripe'), providerStub('stripe-test')],
              checkout: 'stripe',
              testCheckout: 'stripe-test',
              requireTestCheckoutForSynthetic: true,
            }),
            notifier: () => () => Promise.resolve(),
          });
          try {
            const output = await executor.execute(
              {
                db,
                sql: db,
                blobs: {
                  open: () => Promise.reject(new Error('no blobs')),
                  bytes: () => Promise.reject(new Error('no blobs')),
                },
                env: {
                  actorId: 'acc-1',
                  deviceId: 'dev-1',
                  accountId: 'acc-1',
                  isAnon: false,
                  synthetic: kind === 'synthetic account',
                  now: () => new Date(NOW_MS),
                },
                operation: {
                  id: 'op-dmn',
                  attempt: 1,
                  idempotencyKey: 'op-dmn',
                  step: (key, effect) => effect.run(`op-dmn:${key}`),
                },
              },
              { returnUrl: 'https://app.test/more/billing' }
            );
            const routedProvider =
              'requiresAction' in output && output.requiresAction
                ? output.result.provider
                : 'provider' in output
                  ? output.provider
                  : undefined;
            return { answer: routedProvider === 'stripe-test' ? 'yes' : 'no' };
          } catch {
            return { answer: 'no' };
          }
        } finally {
          await db.disconnect();
        }
      },
    },
  },
});
