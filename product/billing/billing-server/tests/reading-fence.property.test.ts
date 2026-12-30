import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type {
  SubscriptionChange,
  SubscriptionStatus,
} from '@platform/payments-shared/subscription';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { projectSubscriptionChange } from '@product/billing-server/apply-subscription-change';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import fc from 'fast-check';

const ACCOUNT = '11111111-1111-4111-8111-111111111414';
const NOW = 1_800_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function readAtOf(reading: { readAtMs: number }): number {
  return reading.readAtMs;
}

function readingsAt<T extends { readAtMs: number }>(
  readings: readonly T[],
  readAtMs: number
): T[] {
  return readings.filter((r) => r.readAtMs === readAtMs);
}

type Reading = {
  readonly status: SubscriptionStatus;
  readonly periodEndMs: number;
  readonly readAtMs: number;
};

function changeOf(reading: Pick<Reading, 'status' | 'periodEndMs'>) {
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

function project(store: Store, reading: Reading): Promise<boolean> {
  return store.db.transaction((tx) =>
    projectSubscriptionChange({
      tx,
      clock: store.clock,
      accountId: ACCOUNT,
      change: changeOf(reading),
      readAtMs: reading.readAtMs,
    })
  );
}

const providerHistory = fc
  .array(
    fc.record({
      status: fc.constantFrom<SubscriptionStatus>(
        'active',
        'trialing',
        'ended'
      ),
      periodEndMs: fc
        .integer({ min: 1, max: 400 })
        .map((d) => NOW + d * DAY_MS),
      readGapMs: fc.integer({ min: 0, max: 3 }),
    }),
    { minLength: 1, maxLength: 7 }
  )
  .map((entries) => {
    let readAtMs = NOW;
    return entries.map((entry) => {
      readAtMs += entry.readGapMs;
      return {
        status: entry.status,
        periodEndMs: entry.periodEndMs,
        readAtMs,
      };
    });
  });

describe('a subscription reading', () => {
  test('taken before a newer one never overwrites it, whatever order the writes commit in', async () => {
    await assertProperty(
      'projection keeps the newest reading',
      fc.asyncProperty(
        providerHistory.chain((readings) =>
          fc.tuple(
            fc.constant(readings),
            fc.shuffledSubarray(readings, {
              minLength: readings.length,
              maxLength: readings.length,
            })
          )
        ),
        async ([readings, commitOrder]) => {
          const store = await openStore();
          try {
            let newestMs = Number.NEGATIVE_INFINITY;
            for (const reading of commitOrder) {
              store.time.now += 1;
              const applied = await project(store, reading);
              expect(applied).toBe(reading.readAtMs >= newestMs);
              newestMs = Math.max(newestMs, reading.readAtMs);
              expect((await stored(store))?.readAtMs).toBe(newestMs);
            }
            const lastRead = Math.max(...readings.map(readAtOf));
            const finals = readingsAt(commitOrder, lastRead);
            const lastCommitted = finals.at(-1);
            expect(await stored(store)).toEqual(
              lastCommitted === undefined
                ? null
                : {
                    status: lastCommitted.status,
                    periodEndMs: lastCommitted.periodEndMs,
                    readAtMs: lastCommitted.readAtMs,
                  }
            );
          } finally {
            await store.db.disconnect();
          }
        }
      )
    );
  });
});
