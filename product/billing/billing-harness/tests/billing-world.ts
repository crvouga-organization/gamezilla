import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { NotificationGate } from '@platform/test-runtime-shared/notification-policy';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import type {
  HarnessBillingProvider,
  HarnessBillingProviders,
} from '@product/test-world-harness/billing';
import type { Hono } from 'hono';
import type { BillingOperationName } from './billing-world-operations';

export const SUBSCRIBER_ACCOUNT = '11111111-1111-4111-8111-111111111777';

export type BillingWorld = {
  readonly session: Session;
  readonly db: SqlClient;
  readonly notifications: NotificationGate;
  readonly providers: HarnessBillingProviders;
  readonly provider: HarnessBillingProvider;
  readonly observer: SubscriptionBilling;
  readonly app: Hono;
  readonly operate: (
    name: BillingOperationName,
    args: unknown
  ) => Promise<number>;
  readonly pushes: string[];
  readonly answers: number[];
  readonly paidSessions: string[];
};

export async function customerOf(world: BillingWorld): Promise<string | null> {
  return await new CustomerLinks(world.db).customerOf(
    SUBSCRIBER_ACCOUNT,
    world.provider.id
  );
}
