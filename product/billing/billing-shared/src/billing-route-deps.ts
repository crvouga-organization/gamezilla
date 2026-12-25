import type { Clock } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type BillingNotify = (
  accountId: string,
  label: string,
  tables: readonly string[]
) => Promise<void>;

export type BillingRouteDeps = {
  readonly getSqlClient: () => SqlClient;
  readonly billing: SubscriptionProviders | null;
  readonly createId: CreateId;
  readonly clock: Clock;
  readonly log: Logger;
  readonly notifyUser: BillingNotify;
};
