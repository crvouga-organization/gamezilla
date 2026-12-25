import type { SubscriptionPayment } from '@pkgs/billing-root-shared-ts/subscription';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk, join } from '@pkgs/sql-root-shared-ts/sql';
import {
  querySqlChunks,
  runSqlChunks,
} from '@pkgs/sql-root-shared-ts/sql-batches';
import { recordPaymentTelemetry } from './telemetry';

type PreparedPayment = {
  readonly id: string;
  readonly payment: SubscriptionPayment;
  readonly eraseBy: string;
};

function nonnegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function validatePayment(payment: SubscriptionPayment): void {
  if (
    typeof payment.id !== 'string' ||
    !payment.id ||
    payment.id.trim() !== payment.id ||
    typeof payment.currency !== 'string' ||
    !/^[a-zA-Z]{3}$/.test(payment.currency) ||
    !nonnegativeInteger(payment.paidAtMs) ||
    !nonnegativeInteger(payment.amountMinor) ||
    !nonnegativeInteger(payment.refundedMinor) ||
    payment.refundedMinor > payment.amountMinor
  )
    throw new Error('billing: invalid payment');
}

function matchDuplicate(
  payment: SubscriptionPayment,
  prior?: SubscriptionPayment
): void {
  if (!prior) return;
  if (
    prior.paidAtMs !== payment.paidAtMs ||
    prior.amountMinor !== payment.amountMinor ||
    prior.currency !== payment.currency ||
    prior.refundedMinor !== payment.refundedMinor
  )
    throw new Error('billing: conflicting payment');
}

async function recordedActivePayments(
  tx: SqlTx,
  prepared: readonly PreparedPayment[],
  recorded: readonly { id: string }[]
): Promise<readonly PreparedPayment[]> {
  const ids = new Set(recorded.map((row) => row.id));
  const skipped = prepared.filter((item) => !ids.has(item.id));
  await runSqlChunks(skipped, 100, async (chunk) => {
    const conflicts = await tx.query(sql<{ id: string }>`
      SELECT id FROM billing_payment_evidence
      WHERE id IN (${join(chunk.map((item) => item.id))}) AND deleted_at IS NULL
      ORDER BY id LIMIT 1
    `);
    if (conflicts.length > 0) throw new Error('billing: conflicting payment');
  });
  return prepared.filter((item) => ids.has(item.id));
}

async function retainedPayments(
  tx: SqlTx,
  accountId: string,
  provider: string,
  expired: readonly PreparedPayment[]
): Promise<readonly PreparedPayment[]> {
  const held = await querySqlChunks(expired, 100, (chunk) =>
    tx.query(sql<{
      id: string;
      account_id: string;
      provider: string;
      payment_id: string;
      amount_minor: number | string;
      currency: string;
      paid_at: string;
    }>`
      SELECT id, account_id, provider, payment_id, amount_minor, currency, paid_at
      FROM billing_payment_evidence
      WHERE id IN (${join(chunk.map((item) => item.id))})
        AND deleted_at IS NULL AND legal_purpose IS NOT NULL
    `)
  );
  const byId = new Map(held.map((row) => [row.id, row]));
  return expired.filter(({ id, payment }) => {
    const row = byId.get(id);
    if (!row) return false;
    if (
      row.account_id !== accountId ||
      row.provider !== provider ||
      row.payment_id !== payment.id ||
      Number(row.amount_minor) !== payment.amountMinor ||
      row.currency !== payment.currency ||
      Date.parse(row.paid_at) !== payment.paidAtMs
    )
      throw new Error('billing: conflicting payment');
    return true;
  });
}

async function updateRetainedExpiredPayments(
  tx: SqlTx,
  accountId: string,
  provider: string,
  input: {
    readonly nowMs: number;
    readonly expired: readonly PreparedPayment[];
  }
): Promise<void> {
  const { nowMs, expired } = input;
  if (expired.length === 0) return;
  const now = new Date(nowMs).toISOString();
  const retained = await retainedPayments(tx, accountId, provider, expired);
  const recorded = await querySqlChunks(retained, 100, (chunk) => {
    const cases = chunk.map(
      (item) => sql`WHEN ${item.id} THEN ${item.payment.refundedMinor}`
    );
    return tx.query(sql<{ id: string }>`
      UPDATE billing_payment_evidence
      SET refunded_minor = CASE id ${join(cases, ' ')} ELSE refunded_minor END,
          updated_at = ${now}
      WHERE id IN (${join(chunk.map((item) => item.id))})
        AND account_id = ${accountId} AND provider = ${provider}
        AND deleted_at IS NULL AND legal_purpose IS NOT NULL
      RETURNING id
    `);
  });
  const updated = new Set(recorded.map((row) => row.id));
  for (const item of retained) {
    if (!updated.has(item.id)) continue;
    await recordPaymentTelemetry(tx, provider, item.payment, nowMs);
  }
}

async function upsertActivePayments(
  tx: SqlTx,
  accountId: string,
  provider: string,
  input: { readonly nowMs: number; readonly active: readonly PreparedPayment[] }
): Promise<void> {
  const { nowMs, active } = input;
  if (active.length === 0) return;
  const now = new Date(nowMs).toISOString();
  const recordedRows = await querySqlChunks(active, 50, (chunk) =>
    tx.query(sql<{ id: string }>`
      INSERT INTO billing_payment_evidence (id, created_at, updated_at, account_id, provider, payment_id, paid_at, amount_minor, currency, refunded_minor, erase_by)
      VALUES ${bulk(
        chunk.map((item) => [
          item.id,
          now,
          now,
          accountId,
          provider,
          item.payment.id,
          new Date(item.payment.paidAtMs).toISOString(),
          item.payment.amountMinor,
          item.payment.currency,
          item.payment.refundedMinor,
          item.eraseBy,
        ])
      )}
      ON CONFLICT (id) DO UPDATE SET refunded_minor = excluded.refunded_minor, updated_at = excluded.updated_at
      WHERE billing_payment_evidence.deleted_at IS NULL
        AND billing_payment_evidence.account_id = excluded.account_id
        AND billing_payment_evidence.provider = excluded.provider
        AND billing_payment_evidence.payment_id = excluded.payment_id
        AND billing_payment_evidence.amount_minor = excluded.amount_minor
        AND billing_payment_evidence.currency = excluded.currency
        AND billing_payment_evidence.paid_at = excluded.paid_at
      RETURNING id
    `)
  );
  const recorded = await recordedActivePayments(tx, active, recordedRows);
  for (const item of recorded) {
    const eventId = `billing-payment-retention:${provider}:${item.payment.id}`;
    await new Outbox({
      tx,
      env: { now: () => new Date(nowMs), createId: () => eventId },
    }).send({
      id: eventId,
      message: paymentRetentionEnded({ paymentId: item.payment.id }),
      availableAt: new Date(item.eraseBy),
    });
    await recordPaymentTelemetry(tx, provider, item.payment, nowMs);
  }
}

export const paymentRetentionEnded = createMessageNamespace(
  'billing',
  'privacy'
)(
  'retention-ended',
  (value): value is { readonly paymentId: string } =>
    isPlainRecord(value) && typeof value['paymentId'] === 'string'
);

export function paymentEraseBy(paidAtMs: number): string {
  const end = new Date(paidAtMs);
  end.setUTCFullYear(end.getUTCFullYear() + 7);
  return end.toISOString();
}

export async function recordPaymentEvidence(
  tx: SqlTx,
  accountId: string,
  provider: string,
  input: { payments: readonly SubscriptionPayment[]; nowMs: number }
): Promise<void> {
  const { payments, nowMs } = input;
  const byId = new Map<string, PreparedPayment>();
  for (const payment of payments) {
    const id = `${provider}:${payment.id}`;
    validatePayment(payment);
    matchDuplicate(payment, byId.get(id)?.payment);
    byId.set(id, { id, payment, eraseBy: paymentEraseBy(payment.paidAtMs) });
  }
  const expired: PreparedPayment[] = [];
  const active: PreparedPayment[] = [];
  for (const item of byId.values()) {
    if (Date.parse(item.eraseBy) <= nowMs) expired.push(item);
    else active.push(item);
  }
  await updateRetainedExpiredPayments(tx, accountId, provider, {
    nowMs,
    expired,
  });
  await upsertActivePayments(tx, accountId, provider, { nowMs, active });
}

export async function eraseExpiredPaymentEvidence(
  tx: SqlTx,
  nowMs: number
): Promise<void> {
  const now = new Date(nowMs).toISOString();
  await tx.run(
    sql`UPDATE billing_payment_evidence SET deleted_at = ${now}, account_id = ${null}, payment_id = ${null}, paid_at = ${null}, amount_minor = ${null}, currency = ${null}, refunded_minor = ${null}, updated_at = ${now} WHERE erase_by <= ${now} AND legal_purpose IS NULL AND deleted_at IS NULL`
  );
}
