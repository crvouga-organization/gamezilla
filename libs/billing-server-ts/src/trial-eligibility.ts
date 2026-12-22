import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

type TrialReader = {
  readonly query: (
    query: Sql<Record<string, unknown>>
  ) => Promise<readonly unknown[]>;
};

function membershipsOf(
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
  knownMemberships?: readonly unknown[]
): Promise<boolean> {
  const memberships = knownMemberships ?? (await membershipsOf(db, accountId));
  if (memberships.length > 0) return false;
  return (await paymentsOf(db, accountId)).length === 0;
}
