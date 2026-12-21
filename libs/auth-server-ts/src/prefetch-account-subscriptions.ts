import { LINKED_SESSION_SUBSCRIPTION_LIMIT } from '@pkgs/auth-root-shared-ts/linked-subscription-prefetch';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

type Row = Record<string, unknown>;

export function prefetchSignedInAccountSubscriptions(
  db: Pick<SqlClient, 'query'>,
  identity: { readonly isAnon: boolean; readonly accountId: string | null }
): { readonly id: string; readonly read: Promise<readonly Row[]> } | undefined {
  if (identity.isAnon || identity.accountId === null) return undefined;
  const read = db.query(sql<Row>`
    SELECT *
    FROM billing_subscriptions
    WHERE account_id = ${identity.accountId}
    ORDER BY updated_at DESC NULLS LAST, id ASC
    LIMIT ${LINKED_SESSION_SUBSCRIPTION_LIMIT}
  `);
  void read.catch(() => undefined);
  return { id: identity.accountId, read };
}
