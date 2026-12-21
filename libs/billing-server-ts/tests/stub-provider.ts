import type { MembershipBilling } from '@pkgs/billing-root-shared-ts/membership';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export function stubProvider(
  overrides: Partial<MembershipBilling> = {}
): MembershipBilling {
  return {
    provider: 'stub',
    startCheckout: (input) =>
      new Promise((resolve) => {
        resolve({
          kind: 'checkout',
          customerId: input.customerId ?? 'cus_new',
          url: 'https://pay.test/cs_1',
        });
      }),
    openPortal: () => Promise.resolve({ url: 'https://pay.test/portal' }),
    cancelMembership: () => Promise.resolve(),
    refundPayment: () => Promise.resolve(),
    readCallback: () => Promise.resolve({ kind: 'ignored' }),
    readMembership: () => Promise.resolve(null),
    listMemberships: () => Promise.resolve({ memberships: [], cursor: null }),
    readPaidCheckout: () => Promise.resolve(null),
    closeCheckouts: () => Promise.resolve(null),
    readLiveMembership: () => Promise.resolve(null),
    readPayments: () => Promise.resolve([]),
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

export async function membershipStatuses(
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
