import type { MembershipPayment } from '@pkgs/billing-root-shared-ts/membership';
import type { PaddleApi } from './paddle-api';
import {
  isPaddleAdjustmentRow,
  isPaddlePaidTransaction,
  type PaddlePaidTransaction,
} from './paddle-guards';
import { minorAmount } from './refund-plan';

export function requireUniqueRows(
  rows: readonly { readonly id: string }[]
): void {
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error('paddle: duplicate settlement record');
}

async function paymentOf(
  api: PaddleApi,
  transaction: PaddlePaidTransaction
): Promise<MembershipPayment> {
  const paid = transaction.payments
    .filter((payment) => payment.status === 'captured')
    .map((payment) => Date.parse(payment.captured_at ?? ''));
  const paidAtMs = Math.max(...paid);
  if (!Number.isFinite(paidAtMs))
    throw new Error(
      'paddle: completed transaction missing a captured payment time'
    );
  const adjustments = await api.list(
    `/adjustments?transaction_id=${encodeURIComponent(transaction.id)}&per_page=200`,
    isPaddleAdjustmentRow
  );
  requireUniqueRows(adjustments);
  const amountMinor = minorAmount(transaction.details.totals.grand_total);
  let refundedMinor = 0;
  for (const row of adjustments) {
    if (
      row.transaction_id !== transaction.id ||
      row.currency_code !== transaction.currency_code
    )
      throw new Error('paddle: adjustment does not match transaction');
    if (row.action === 'refund' && row.status === 'approved')
      refundedMinor += minorAmount(row.totals.total);
  }
  if (refundedMinor > amountMinor)
    throw new Error('paddle: approved refunds exceed payment');
  return {
    id: transaction.id,
    paidAtMs,
    amountMinor,
    currency: transaction.currency_code,
    refundedMinor,
  };
}

export async function readPaddlePayments(
  api: PaddleApi,
  customerId: string
): Promise<MembershipPayment[]> {
  const transactions = await api.list(
    `/transactions?customer_id=${encodeURIComponent(customerId)}&status=completed&per_page=200`,
    isPaddlePaidTransaction
  );
  requireUniqueRows(transactions);
  const paid = transactions.filter((transaction) => {
    if (
      transaction.customer_id !== customerId ||
      transaction.status !== 'completed'
    )
      throw new Error('paddle: unexpected transaction for customer');
    return minorAmount(transaction.details.totals.grand_total) > 0;
  });
  return Promise.all(paid.map((transaction) => paymentOf(api, transaction)));
}
