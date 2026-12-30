import { changedAt } from '@platform/payments-shared/subscription';
import type { Subscription } from '@platform/payments-shared/subscription';
import { minorAmount, type RefundAdjustment } from './refund-plan';
import type {
  PaddleAdjustmentRow,
  PaddleRefundTransaction,
} from './settlement-guards';
import { subscriptionStatusOf } from './subscription-status';
import type { PaddleSubscription } from './wire';
import { PADDLE_CUSTOM_DATA } from './wire';

export const PAID_TRANSACTION_STATUSES = new Set([
  'completed',
  'paid',
  'billed',
]);

export function checkRefundAmounts(
  adjustments: readonly (RefundAdjustment & PaddleAdjustmentRow)[],
  transaction: PaddleRefundTransaction
) {
  const { line_items, totals } = transaction.details;
  const gross = line_items.reduce(
    (sum, item) => sum + minorAmount(item.totals.total),
    0
  );
  if (gross !== minorAmount(totals.grand_total))
    throw new Error('paddle: inconsistent transaction amounts');
  for (const entry of adjustments) {
    if (entry.currency_code !== transaction.currency_code)
      throw new Error('paddle: refund currency changed');
    if (entry.action === 'refund' && entry.status === 'approved') {
      const returned = entry.items.reduce(
        (sum, item) => sum + minorAmount(item.totals.total),
        0
      );
      if (returned !== minorAmount(entry.totals.total))
        throw new Error('paddle: inconsistent adjustment amounts');
    }
  }
}

function readTimeMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function readNonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readMinorAmount(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export type PaddlePriceFields = {
  readonly currency?: string;
  readonly unitAmountMinor?: number;
  readonly priceVersion?: string;
  readonly providerPriceId?: string;
};

export function paddlePriceFields(
  subscription: PaddleSubscription
): PaddlePriceFields {
  const price = subscription.items[0]?.price;
  if (price === undefined) return {};
  const providerPriceId = readNonEmpty(price.id);
  const currency = readNonEmpty(price.unit_price?.currency_code);
  const unitAmountMinor = readMinorAmount(price.unit_price?.amount);
  const priceVersion = readNonEmpty(
    price.custom_data?.[PADDLE_CUSTOM_DATA.priceVersion]
  );
  return {
    ...(currency === null ? {} : { currency: currency.toLowerCase() }),
    ...(unitAmountMinor === null ? {} : { unitAmountMinor }),
    ...(priceVersion === null ? {} : { priceVersion }),
    ...(providerPriceId === null ? {} : { providerPriceId }),
  };
}

export function paddleChangedAt(subscription: PaddleSubscription) {
  return changedAt([readTimeMs(subscription.updated_at)]);
}

function accessEndMs(
  subscription: PaddleSubscription,
  status: Subscription['status']
): number | null {
  const periodEndMs = readTimeMs(subscription.current_billing_period?.ends_at);
  if (status !== 'ended') return periodEndMs;
  const stoppedMs =
    readTimeMs(subscription.canceled_at) ?? readTimeMs(subscription.paused_at);
  if (stoppedMs === null) return periodEndMs;
  return periodEndMs === null ? stoppedMs : Math.min(periodEndMs, stoppedMs);
}

export function toSubscription(subscription: PaddleSubscription): Subscription {
  const status = subscriptionStatusOf(subscription.status);
  const scheduled = subscription.scheduled_change?.action;
  return {
    status,
    periodEndMs: accessEndMs(subscription, status),
    endsAtPeriodEnd:
      status !== 'ended' && (scheduled === 'cancel' || scheduled === 'pause'),
  };
}
