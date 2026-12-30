import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type {
  SubscriptionChange,
  SubscriptionStatus,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { applyCurrentSubscription } from '@product/billing-server/apply-subscription-change';
import { transactWith } from '@product/billing-server/billing-changes';
import { BILLING_TABLES } from '@product/billing-shared/tables';

const ACCOUNT = '11111111-1111-4111-8111-111111111414';
const NOW = 1_800_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function changeOf(reading: {
  readonly status: SubscriptionStatus;
  readonly periodEndMs: number;
}) {
  const change: SubscriptionChange = {
    provider: 'stub',
    customerId: 'cus_fence',
    subscriptionId: 'sub_fence',
    offerPriceKey: 'subscription_monthly',
    subscription: {
      status: reading.status,
      periodEndMs: reading.periodEndMs,
      endsAtPeriodEnd: false,
    },
  };
  return change;
}

async function openStore() {
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...BILLING_TABLES, ...OUTBOX_TABLES])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const time = { now: NOW };
  return { db, time, clock: { now: () => time.now } };
}

type Store = Awaited<ReturnType<typeof openStore>>;

async function stored(store: Store) {
  const rows = await store.db.query(
    sql<{
      status: string;
      current_period_end: string;
      read_at: string;
    }>`SELECT status, current_period_end, read_at FROM billing_subscriptions`
  );
  const row = rows[0];
  return row === undefined
    ? null
    : {
        status: row.status,
        periodEndMs: Date.parse(row.current_period_end),
        readAtMs: Date.parse(row.read_at),
      };
}

describe('a subscription reading', () => {
  test('from a slow reconciler never shows after the cancellation it missed was installed', async () => {
    // regression: billing-older-reading-overwrites-newer
    const store = await openStore();
    try {
      const periodEndMs = NOW + 30 * DAY_MS;
      const ended = changeOf({ status: 'ended', periodEndMs });
      const stillActive = changeOf({ status: 'active', periodEndMs });
      store.time.now = NOW + 1_000;
      await applyCurrentSubscription({
        transact: transactWith(store.db, () => store.clock.now()),
        clock: store.clock,
        accountId: ACCOUNT,
        change: ended,
        readAtMs: NOW + 500,
        read: () => Promise.resolve(ended),
      });

      store.time.now = NOW + 2_000;
      const seenAfterEachWrite: (string | undefined)[] = [];
      await applyCurrentSubscription({
        transact: async (work) => {
          const result = await store.db.transaction(work);
          seenAfterEachWrite.push((await stored(store))?.status);
          return result;
        },
        clock: store.clock,
        accountId: ACCOUNT,
        change: stillActive,
        readAtMs: NOW,
        read: () => Promise.resolve(ended),
      });

      expect(seenAfterEachWrite).toEqual(['ended', 'ended']);
    } finally {
      await store.db.disconnect();
    }
  });
});
