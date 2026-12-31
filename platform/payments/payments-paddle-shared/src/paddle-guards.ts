import { arrayOf, isRecord, isString } from './value-guards';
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
