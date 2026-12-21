import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  type AccessReader,
} from './read-access';

type Row = Record<string, unknown>;

export function prefetchSignedInAccountSubscriptions(
  db: AccessReader,
  identity: { readonly isAnon: boolean; readonly accountId: string | null }
): { readonly id: string; readonly read: Promise<readonly Row[]> } | undefined {
  if (identity.isAnon || identity.accountId === null) return undefined;
  const read = db.query(sql<Row>`
    SELECT *
    FROM billing_subscriptions
    WHERE account_id = ${identity.accountId}
    ORDER BY updated_at DESC NULLS LAST, id ASC
    LIMIT ${ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1}
  `);
  void read.catch(() => undefined);
  return { id: identity.accountId, read };
}
