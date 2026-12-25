import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { OperationFault } from '@platform/sync-engine-server/operation-errors';
import { billingCustomerLinkProvider } from '@product/auth-shared/external-account-providers';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { checkoutExecutor } from '@product/billing-server/checkout-executor';
import { portalExecutor } from '@product/billing-server/portal-executor';
import {
  openBillingPortal as openPortalMutation,
  startCheckout,
} from '@product/billing-shared/billing-operations';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { paymentsOfferedOf } from '@product/permissions-shared/people';
import type {
  ServerCase,
  ServerOperation,
} from '@product/permissions-shared/server';
import {
  authorizeOperation,
  OperationRefused,
} from '@product/permissions-shared/server';

export const BILLING_ROUTE_TABLES = [
  ...BILLING_TABLES,
  ...AUTH_TABLES,
  ...OUTBOX_TABLES,
];

const PROVIDER = 'conformance';

const stubProvider: SubscriptionBilling = {
  provider: PROVIDER,
  cancelSubscription: () =>
    Promise.reject(new Error('cancellation is outside this fixture')),
  closeCheckouts: async () => null,
  readLiveSubscription: async () => null,
  readPayments: () => Promise.resolve([]),
  refundPayment: () =>
    Promise.reject(new Error('refund is outside this fixture')),
  startCheckout: (input) =>
    Promise.resolve({
      kind: 'checkout',
      customerId: input.customerId ?? 'customer-new',
      url: 'https://pay.test/checkout',
    }),
  openPortal: () => Promise.resolve({ url: 'https://pay.test/portal' }),
  readCallback: () => Promise.resolve({ kind: 'ignored' }),
  readSubscription: () => Promise.resolve(null),
  listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
  readPaidCheckout: () => Promise.resolve(null),
};

function paymentsOffered(c: ServerCase): boolean {
  return paymentsOfferedOf(c.input);
}

function billingOperation(
  mutation: { readonly name: string },
  executorOf: typeof checkoutExecutor | typeof portalExecutor
): ServerOperation {
  return async (c) => {
    if (!paymentsOffered(c))
      throw new OperationRefused('billing is not configured');
    const executor = executorOf({
      billing: createSubscriptionProviders({
        all: [stubProvider],
        checkout: PROVIDER,
      }),
      notifier: () => () => Promise.resolve(),
    });
    const env = {
      actorId: c.env.actorId,
      deviceId: c.env.deviceId,
      accountId: c.env.accountId,
      isAnon: c.env.isAnon,
      now: () => new Date(c.nowMs),
    };
    const args = { returnUrl: 'https://app.test/more/billing' };
    await authorizeOperation(mutation.name)(c);
    await executor.authorize?.({ db: c.db, env }, args);
    try {
      await executor.execute(
        {
          db: c.db,
          sql: c.db,
          blobs: {
            open: () => Promise.reject(new Error('no blobs')),
            bytes: () => Promise.reject(new Error('no blobs')),
          },
          env,
          operation: {
            id: 'conformance',
            attempt: 1,
            idempotencyKey: 'conformance',
            step: (key, effect) => effect.run(`conformance:${key}`),
          },
        },
        args
      );
    } catch (error) {
      if (error instanceof OperationFault && error.failure.kind === 'rejected')
        throw new OperationRefused(error.failure.code);
      throw error;
    }
  };
}

export const subscribe = billingOperation(startCheckout, checkoutExecutor);

export const openBillingPortal = billingOperation(
  openPortalMutation,
  portalExecutor
);

export async function seedBillingCustomer(c: ServerCase): Promise<void> {
  if (c.env.isAnon || c.env.accountId === null) return;
  await new ExternalAccountRepository(c.db).insertExternalAccountOrGet({
    userId: c.env.accountId,
    provider: billingCustomerLinkProvider(PROVIDER),
    externalId: 'customer-existing',
    now: () => c.nowMs,
    createId: c.env.createId,
  });
}
