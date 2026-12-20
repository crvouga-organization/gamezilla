import {
  isAdjustmentAction,
  type RefundAdjustment,
  type RefundLineItem,
} from './refund-plan';
import type {
  PaddleCustomer,
  PaddleEvent,
  PaddleNotificationSetting,
  PaddlePortalSession,
  PaddlePrice,
  PaddleProduct,
  PaddleSubscription,
  PaddleTransaction,
} from './wire';

export type Guard<T> = (value: unknown) => value is T;

export type PaddlePaidTransaction = {
  readonly customer_id: string;
  readonly status: string;
  readonly id: string;
  readonly currency_code: string;
  readonly details: { readonly totals: { readonly grand_total: string } };
  readonly payments: readonly {
    readonly captured_at?: string | null;
    readonly status: string;
  }[];
};

export type PaddleAdjustmentRow = {
  readonly id: string;
  readonly transaction_id: string;
  readonly currency_code: string;
  readonly action: string;
  readonly status: string;
  readonly totals: { readonly total: string };
};

export type PaddleRefundTransaction = {
  readonly currency_code: string;
  readonly id: string;
  readonly details: {
    readonly totals: { readonly grand_total: string };
    readonly line_items: readonly RefundLineItem[];
  };
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function arrayOf<T>(guard: Guard<T>): Guard<readonly T[]> {
  return (value): value is readonly T[] =>
    Array.isArray(value) && value.every((item) => guard(item));
}

export function isPaddleProduct(value: unknown): value is PaddleProduct {
  return isRecord(value) && isString(value['id']) && isString(value['name']);
}

function isCycle(value: unknown): boolean {
  return (
    value === null ||
    (isRecord(value) &&
      typeof value['frequency'] === 'number' &&
      Number.isSafeInteger(value['frequency']) &&
      value['frequency'] > 0 &&
      typeof value['interval'] === 'string' &&
      ['day', 'week', 'month', 'year'].includes(value['interval']))
  );
}

function isMoney(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value['amount']) &&
    /^\d+$/.test(value['amount']) &&
    isString(value['currency_code'])
  );
}

function isOverride(value: unknown): boolean {
  return (
    isRecord(value) &&
    isMoney(value['unit_price']) &&
    arrayOf(isString)(value['country_codes'])
  );
}

export function isPaddlePrice(value: unknown): value is PaddlePrice {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    value['id'].length > 0 &&
    isString(value['product_id']) &&
    isMoney(value['unit_price']) &&
    Array.isArray(value['unit_price_overrides']) &&
    value['unit_price_overrides'].every(isOverride) &&
    isCycle(value['billing_cycle']) &&
    isCycle(value['trial_period'])
  );
}

export function isPaddleCustomer(value: unknown): value is PaddleCustomer {
  return isRecord(value) && isString(value['id']);
}

export function isPaddleTransaction(
  value: unknown
): value is PaddleTransaction {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isString(value['customer_id']) &&
    isString(value['status'])
  );
}

export function isPaddlePortalSession(
  value: unknown
): value is PaddlePortalSession {
  if (!isRecord(value) || !isRecord(value['urls'])) return false;
  const general = value['urls']['general'];
  return isRecord(general) && isString(general['overview']);
}

function isSubscriptionItem(
  value: unknown
): value is PaddleSubscription['items'][number] {
  return isRecord(value) && isRecord(value['price']);
}

const isSubscriptionItems = arrayOf(isSubscriptionItem);

export function isPaddleSubscription(
  value: unknown
): value is PaddleSubscription {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isString(value['status']) &&
    isString(value['customer_id']) &&
    isSubscriptionItems(value['items'])
  );
}

export function isPaddleNotificationSetting(
  value: unknown
): value is PaddleNotificationSetting {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isString(value['description']) &&
    isString(value['destination']) &&
    Array.isArray(value['subscribed_events'])
  );
}

export function isPaddleEvent(value: unknown): value is PaddleEvent {
  return (
    isRecord(value) &&
    isString(value['event_id']) &&
    isString(value['event_type']) &&
    isString(value['occurred_at']) &&
    isRecord(value['data'])
  );
}

function isPayment(
  value: unknown
): value is PaddlePaidTransaction['payments'][number] {
  return (
    isRecord(value) &&
    isString(value['status']) &&
    (value['status'] !== 'captured' || isString(value['captured_at']))
  );
}

const isPayments = arrayOf(isPayment);

export function isPaddlePaidTransaction(
  value: unknown
): value is PaddlePaidTransaction {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isString(value['customer_id']) &&
    isString(value['status']) &&
    isString(value['currency_code']) &&
    /^[A-Z]{3}$/.test(value['currency_code']) &&
    isPayments(value['payments']) &&
    isRecord(value['details']) &&
    isRecord(value['details']['totals']) &&
    isString(value['details']['totals']['grand_total'])
  );
}

function hasAdjustmentIdentity(value: Record<string, unknown>): boolean {
  return isString(value['id']) && isString(value['transaction_id']);
}

export function isPaddleAdjustmentRow(
  value: unknown
): value is PaddleAdjustmentRow {
  return (
    isRecord(value) &&
    hasAdjustmentIdentity(value) &&
    isAdjustmentAction(value['action']) &&
    isString(value['status']) &&
    isString(value['currency_code']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

function isRefundItem(
  value: unknown
): value is RefundAdjustment['items'][number] {
  return (
    isRecord(value) &&
    isString(value['item_id']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

const isRefundItems = arrayOf(isRefundItem);

export function isRefundAdjustment(
  value: unknown
): value is RefundAdjustment & PaddleAdjustmentRow {
  return (
    isRecord(value) &&
    isRefundItems(value['items']) &&
    isPaddleAdjustmentRow(value)
  );
}

export function isRefundLineItem(value: unknown): value is RefundLineItem {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

const isRefundLineItems = arrayOf(isRefundLineItem);

export function isPaddleRefundTransaction(
  value: unknown
): value is PaddleRefundTransaction {
  if (!isRecord(value) || !isString(value['id']) || !isRecord(value['details']))
    return false;
  return (
    isString(value['currency_code']) &&
    /^[A-Z]{3}$/.test(value['currency_code']) &&
    isRecord(value['details']['totals']) &&
    isString(value['details']['totals']['grand_total']) &&
    isRefundLineItems(value['details']['line_items'])
  );
}

export function acceptAnyValue(_value: unknown): _value is unknown {
  return true;
}
