export type RefundAdjustment = {
  readonly action: string;
  readonly status: string;
  readonly items: readonly {
    readonly item_id: string;
    readonly totals: { readonly total: string };
  }[];
};

export type RefundLineItem = {
  readonly id: string;
  readonly totals: { readonly total: string };
};

export type RefundPlan =
  | { readonly type: 'full' }
  | {
      readonly type: 'partial';
      readonly tax_mode: 'internal';
      readonly items: readonly {
        readonly item_id: string;
        readonly type: 'partial';
        readonly amount: string;
      }[];
    };

const ADJUSTMENT_ACTIONS = new Set([
  'refund',
  'credit',
  'credit_reverse',
  'chargeback',
  'chargeback_reverse',
  'chargeback_warning',
  'chargeback_warning_reverse',
]);

export function isAdjustmentAction(value: unknown): value is string {
  return typeof value === 'string' && ADJUSTMENT_ACTIONS.has(value);
}

export function planPaddleRefund(
  adjustments: readonly RefundAdjustment[],
  lineItems: readonly RefundLineItem[]
): RefundPlan | null {
  if (adjustments.some((entry) => !isAdjustmentAction(entry.action)))
    throw new Error('paddle: unrecognized adjustment action');
  const refunds = adjustments.filter((entry) => entry.action === 'refund');
  if (refunds.some((entry) => entry.status === 'pending_approval')) return null;
  if (refunds.some((entry) => !['approved', 'rejected'].includes(entry.status)))
    throw new Error('paddle: unrecognized refund state');
  const approved = refunds.filter((entry) => entry.status === 'approved');
  if (approved.length === 0) return { type: 'full' };
  return remainingRefund(approved, lineItems);
}

function remainingRefund(
  approved: readonly RefundAdjustment[],
  lineItems: readonly RefundLineItem[]
): RefundPlan | null {
  if (approved.some((entry) => entry.items.length === 0))
    throw new Error('paddle: missing approved refund items');
  const ids = new Set(lineItems.map((item) => item.id));
  if (
    ids.size !== lineItems.length ||
    approved.some((entry) => entry.items.some((item) => !ids.has(item.item_id)))
  )
    throw new Error('paddle: inconsistent refund line items');
  const items = lineItems.flatMap((item) => {
    const returned = approved
      .flatMap((entry) => entry.items)
      .filter((entry) => entry.item_id === item.id)
      .reduce((sum, entry) => sum + minorAmount(entry.totals.total), 0);
    const remaining = minorAmount(item.totals.total) - returned;
    if (remaining < 0)
      throw new Error('paddle: approved refunds exceed line total');
    return remaining === 0
      ? []
      : [
          {
            item_id: item.id,
            type: 'partial' as const,
            amount: String(remaining),
          },
        ];
  });
  return items.length === 0
    ? null
    : { type: 'partial', tax_mode: 'internal', items };
}

export function minorAmount(value: string): number {
  const amount = Number(value);
  if (
    typeof value !== 'string' ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(amount)
  )
    throw new Error('paddle: unreadable adjustment amount');
  return amount;
}
