import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import { numberedTransaction } from '@platform/sync-engine-server/numbered-transaction';
import {
  changesToOwners,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import { BILLING_EXTERNAL_SOURCE } from '@product/billing-shared/billing-summary-query';

export const SUBSCRIPTION_TABLES = ['billing_subscriptions'] as const;
export const CUSTOMER_TABLES = ['auth_external_accounts'] as const;

export type Transact = <T>(
  work: (tx: SqlTx) => Promise<T>,
  changed?: (result: T) => TopicChanges
) => Promise<T>;

export function subscriptionChange(accountId: string): TopicChanges {
  return changesToOwners(
    [accountId],
    [...SUBSCRIPTION_TABLES, BILLING_EXTERNAL_SOURCE]
  );
}

export function customerChange(accountId: string): TopicChanges {
  return changesToOwners([accountId], CUSTOMER_TABLES);
}

export const NO_CHANGE: TopicChanges = new Map();

export function transactWith(
  sqlClient: SqlClient,
  now: () => number
): Transact {
  return async (work, changed = () => NO_CHANGE) => {
    const { result } = await numberedTransaction(sqlClient, work, {
      now,
      changed,
    });
    return result;
  };
}

export function transactWithin(tx: SqlTx): Transact {
  return (work) => work(tx);
}
