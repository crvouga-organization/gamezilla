import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
} from '@product/auth-shared/auth-storage-keys';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  accountIdOf,
  actorLocalSql,
} from '@product/test-world-harness/identity';
import { subscriptionsEverywhere } from './billing-provider-driver';

async function subscriptionRows(db: SqlTx, accountId: string) {
  return db.query(sql<Record<string, unknown>>`
    SELECT id, status, current_period_end, updated_at, deleted_at
    FROM billing_subscriptions WHERE account_id = ${accountId}
  `);
}

export async function billingSubscriptionDiagnostics(
  s: ProductHarness,
  actor: string
): Promise<string> {
  const account = await accountIdOf(s, actor);
  if (account === null) return 'No account';
  const local = actorLocalSql(s, actor);
  const env = await s.harness.client(actor);
  const providers = await subscriptionsEverywhere(s, account);
  return JSON.stringify({
    now: s.session.ports.clock.now(),
    identity: {
      account,
      localAccount: env.secureStorage.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
      expiresAt: env.secureStorage.getValue(SESSION_EXPIRES_AT_KEY),
    },
    providers: providers.map(({ provider, subscriptions }) => ({
      provider: provider.id,
      now: provider.now(),
      subscriptions: subscriptions.map((item) => ({
        id: item.id,
        status: item.status,
        created: item.created,
        periodEnd: item.items.data[0]?.current_period_end,
      })),
    })),
    shared: await subscriptionRows(s.harness.serverSql.sqlClient, account),
    local: local === null ? null : await subscriptionRows(local, account),
  });
}
