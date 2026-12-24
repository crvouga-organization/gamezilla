import { expect, test } from 'bun:test';
import {
  eraseExpiredPaymentEvidence,
  paymentEraseBy,
  paymentRetentionEnded,
  recordPaymentEvidence,
} from '@libs/billing-shared-ts/payment-evidence';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { paymentReconciledEvent } from '@libs/billing-shared-ts/telemetry';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import type { SubscriptionPayment } from '@pkgs/billing-root-shared-ts/subscription';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import sql from '@pkgs/sql-root-shared-ts/sql';

const payment = {
  id: 'charge_1',
  paidAtMs: Date.parse('2020-08-05T00:00:00.000Z'),
  amountMinor: 700,
  currency: 'usd',
  refundedMinor: 0,
};
const end = Date.parse('2027-08-05T00:00:00.000Z');

async function fixture() {
  const db = await openConformanceDb([...BILLING_TABLES, ...OUTBOX_TABLES]);
  function record(
    payments: readonly SubscriptionPayment[],
    nowMs = payment.paidAtMs,
    accountId = 'alice',
    provider = 'stripe'
  ) {
    return db.transaction((tx) =>
      recordPaymentEvidence(tx, accountId, provider, { payments, nowMs })
    );
  }
  const evidence = () =>
    db.query(sql<Record<string, unknown>>`
      SELECT id, account_id, payment_id, paid_at, amount_minor, currency, refunded_minor, deleted_at
      FROM billing_payment_evidence ORDER BY id`);
  const events = (type: string) =>
    db.query(sql<{ payload: string; available_at: string }>`
      SELECT payload, available_at FROM outbox_events WHERE type = ${type} ORDER BY created_at, id`);
  return {
    db,
    record,
    evidence,
    events,
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

const reconciled = paymentReconciledEvent.outbox.message;

test('duplicate delivery preserves expiry, distinct providers and one telemetry record per revision', async () => {
  await using f = await fixture();
  await f.record([payment, payment]);
  await f.record([payment], end - 2);
  expect(paymentEraseBy(payment.paidAtMs)).toBe(new Date(end).toISOString());
  expect(await f.events(paymentRetentionEnded.type)).toEqual([
    {
      payload: JSON.stringify({ paymentId: payment.id }),
      available_at: new Date(end).toISOString(),
    },
  ]);
  const refund = { ...payment, refundedMinor: 200 };
  await f.record([refund], end - 1);
  await f.record([refund], end - 1);
  const revisions = await f.events(reconciled.type);
  expect(revisions).toHaveLength(2);
  expect(
    revisions.map(({ payload }) => {
      const value: unknown = JSON.parse(payload);
      if (!reconciled.validatePayload(value))
        throw new Error('invalid payment event');
      expect(payload).not.toContain(payment.id);
      return value.attributes['payment.refunded_minor'];
    })
  ).toEqual([0, 200]);
  await f.record([payment], end - 1, 'bob', 'paddle');
  expect(await f.evidence()).toMatchObject([
    { id: 'paddle:charge_1', account_id: 'bob', refunded_minor: 0 },
    { id: 'stripe:charge_1', account_id: 'alice', refunded_minor: 200 },
  ]);
  expect(await f.events(paymentRetentionEnded.type)).toHaveLength(2);
  expect(await f.events(reconciled.type)).toHaveLength(3);
});

test('retention erases exactly at the deadline and only a legal hold allows later refund updates', async () => {
  await using f = await fixture();
  const held = { ...payment, id: 'held' };
  await f.record([payment, held]);
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET legal_purpose = ${'audit'} WHERE payment_id = ${held.id}`
  );
  await eraseExpiredPaymentEvidence(f.db, end - 1);
  expect((await f.evidence()).map((row) => row['account_id'])).toEqual([
    'alice',
    'alice',
  ]);
  await eraseExpiredPaymentEvidence(f.db, end);
  await f.record(
    [
      { ...payment, refundedMinor: 700 },
      { ...held, refundedMinor: 600 },
      { ...payment, id: 'unseen' },
    ],
    end
  );
  await f.record([payment], end - 1);
  expect(await f.evidence()).toMatchObject([
    {
      id: 'stripe:charge_1',
      account_id: null,
      payment_id: null,
      paid_at: null,
      amount_minor: null,
      currency: null,
      refunded_minor: null,
      deleted_at: new Date(end).toISOString(),
    },
    {
      id: 'stripe:held',
      account_id: 'alice',
      refunded_minor: 600,
      deleted_at: null,
    },
  ]);
  expect(await f.events(reconciled.type)).toHaveLength(3);
  expect(await f.events(paymentRetentionEnded.type)).toHaveLength(2);
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET legal_purpose = ${null} WHERE payment_id = ${held.id}`
  );
  await eraseExpiredPaymentEvidence(f.db, end + 1);
  expect((await f.evidence()).map((row) => row['account_id'])).toEqual([
    null,
    null,
  ]);
});

test('another account cannot revise either current or held payment evidence', async () => {
  await using f = await fixture();
  await f.record([payment]);
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET legal_purpose = ${'audit'}`
  );
  const original = await f.evidence();
  for (const now of [end - 1, end]) {
    await expect(
      f.record([{ ...payment, refundedMinor: 700 }], now, 'bob')
    ).rejects.toThrow('conflicting payment');
    expect(await f.evidence()).toEqual(original);
    expect(await f.events(reconciled.type)).toHaveLength(1);
  }
});

test('a different currency, amount or payment date cannot overwrite a capture under the same ID', async () => {
  await using f = await fixture();
  await f.record([payment]);
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET legal_purpose = ${'audit'}`
  );
  const original = await f.evidence();
  for (const delta of [
    { currency: 'eur' },
    { amountMinor: 1500 },
    { paidAtMs: payment.paidAtMs + 1 },
  ]) {
    const changed = { ...payment, ...delta, refundedMinor: 100 };
    await expect(f.record([changed])).rejects.toThrow('conflicting payment');
    await expect(f.record([changed], end + 1)).rejects.toThrow(
      'conflicting payment'
    );
    await expect(f.record([changed, payment])).rejects.toThrow(
      'conflicting payment'
    );
    expect(await f.evidence()).toEqual(original);
  }
  expect(await f.events(reconciled.type)).toHaveLength(1);
});

test('invalid payment totals and ambiguous duplicate refunds reject the whole delivery', async () => {
  await using f = await fixture();
  for (const delta of [
    { amountMinor: -1 },
    { amountMinor: 0.1 },
    { amountMinor: Number.MAX_SAFE_INTEGER + 1 },
    { refundedMinor: -1 },
    { refundedMinor: 701 },
    { refundedMinor: 0.5 },
    { currency: '' },
    { id: '' },
    { id: ' charge' },
    { paidAtMs: -1 },
    { paidAtMs: NaN },
  ]) {
    await expect(
      f.record([payment, { ...payment, id: 'second', ...delta }])
    ).rejects.toThrow('invalid payment');
  }
  await expect(
    f.record([payment, { ...payment, refundedMinor: 50 }])
  ).rejects.toThrow('conflicting payment');
  expect(await f.evidence()).toEqual([]);
  expect(await f.events(reconciled.type)).toEqual([]);
});

test('releasing a legal hold between selection and update suppresses refund telemetry', async () => {
  await using f = await fixture();
  await f.record([payment]);
  await f.db.run(
    sql`UPDATE billing_payment_evidence SET legal_purpose = ${'audit'}`
  );
  await f.db.transaction(async (tx) => {
    let released = false;
    await recordPaymentEvidence(
      {
        run: (query) => tx.run(query),
        query: async (query) => {
          const rows = await tx.query(query);
          if (!released) {
            released = true;
            await tx.run(
              sql`UPDATE billing_payment_evidence SET legal_purpose = ${null}`
            );
          }
          return rows;
        },
      },
      'alice',
      'stripe',
      { payments: [{ ...payment, refundedMinor: 500 }], nowMs: end }
    );
    expect(released).toBe(true);
  });
  expect(await f.evidence()).toMatchObject([{ refunded_minor: 0 }]);
  expect(await f.events(reconciled.type)).toHaveLength(1);
});
