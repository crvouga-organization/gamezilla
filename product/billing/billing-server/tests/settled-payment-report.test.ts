import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { settledPaymentReport } from '@product/billing-server/settled-payment-report';
import { recordPaymentEvidence } from '@product/billing-shared/payment-evidence';
import { BILLING_TABLES } from '@product/billing-shared/tables';

const payments = [
  {
    id: 'payment-1',
    paidAtMs: 1000,
    amountMinor: 700,
    currency: 'usd',
    refundedMinor: 100,
  },
  {
    id: 'payment-2',
    paidAtMs: 1500,
    amountMinor: 650,
    currency: 'eur',
    refundedMinor: 0,
  },
  {
    id: 'payment-3',
    paidAtMs: 2000,
    amountMinor: 700,
    currency: 'usd',
    refundedMinor: 0,
  },
];

test('cash totals reconcile authoritative evidence, duplicates and refunds by currency', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(BILLING_TABLES));
    await reconcileOutbox(db);
    await db.transaction(async (tx) => {
      await recordPaymentEvidence(tx, 'account-1', 'example', {
        payments,
        nowMs: 3000,
      });
      await recordPaymentEvidence(tx, 'account-1', 'example', {
        payments,
        nowMs: 4000,
      });
    });
    expect(
      await settledPaymentReport(db, { fromMs: 1000, untilMs: 2000 })
    ).toEqual([
      {
        currency: 'eur',
        payments: '1',
        settledMinor: '650',
        refundedMinor: '0',
        netMinor: '650',
      },
      {
        currency: 'usd',
        payments: '1',
        settledMinor: '700',
        refundedMinor: '100',
        netMinor: '600',
      },
    ]);
    await db.transaction((tx) =>
      recordPaymentEvidence(tx, 'account-1', 'example', {
        payments: [
          { ...present(payments[0], 'payments[0]'), refundedMinor: 700 },
        ],
        nowMs: 5000,
      })
    );
    const revised = await settledPaymentReport(db, {
      fromMs: 1000,
      untilMs: 2000,
    });
    expect(revised.find((row) => row.currency === 'usd')?.netMinor).toBe('0');
  } finally {
    await db.disconnect();
  }
});
