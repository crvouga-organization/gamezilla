import sql, { type Sql } from '@platform/sql-shared/sql';

type TrialReader = {
  readonly query: (
    query: Sql<Record<string, unknown>>
  ) => Promise<readonly unknown[]>;
};

function subscriptionsOf(
  db: TrialReader,
  accountId: string
): Promise<readonly unknown[]> {
  return db.query(sql<{ readonly found: number }>`
    SELECT 1 AS found FROM billing_subscriptions
    WHERE account_id = ${accountId}
    LIMIT 1
  `);
}

function paymentsOf(
  db: TrialReader,
  accountId: string
): Promise<readonly unknown[]> {
  return db.query(sql<{ readonly found: number }>`
    SELECT 1 AS found FROM billing_payment_evidence
    WHERE account_id = ${accountId}
    LIMIT 1
  `);
}

export async function isTrialEligible(
  db: TrialReader,
  accountId: string,
  knownSubscriptions?: readonly unknown[]
): Promise<boolean> {
  const subscriptions =
    knownSubscriptions ?? (await subscriptionsOf(db, accountId));
  if (subscriptions.length > 0) return false;
  return (await paymentsOf(db, accountId)).length === 0;
}
