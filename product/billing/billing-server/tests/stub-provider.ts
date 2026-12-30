import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

export function stubProvider(
  overrides: Partial<SubscriptionBilling> = {}
): SubscriptionBilling {
  return {
    provider: 'stub',
    startCheckout: async (input) => ({
      kind: 'checkout',
      customerId: input.customerId ?? 'cus_new',
      url: 'https://pay.test/cs_1',
    }),
    openPortal: async () => ({ url: 'https://pay.test/portal' }),
    cancelSubscription: async () => {},
    refundPayment: async () => {},
    readCallback: async () => ({ kind: 'ignored' }),
    readSubscription: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
    ...overrides,
  };
}

export async function linkCustomer(
  db: SqlClient,
  provider: string,
  customerId: string,
  accountId = 'acc_1'
): Promise<void> {
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${`billing:${provider}:${customerId}`}, ${accountId}, ${`billing:${provider}`}, ${customerId})`
  );
}

export async function subscriptionStatuses(
  db: SqlClient,
  accountId = 'acc_1'
): Promise<readonly string[]> {
  const rows = await db.query(
    sql<{
      status: string;
    }>`SELECT status FROM billing_subscriptions WHERE account_id = ${accountId}`
  );
  return rows.map((row) => row.status);
}
