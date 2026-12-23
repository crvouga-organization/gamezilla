import { changedAt } from '@pkgs/billing-root-shared-ts/changed-at';
import type { Membership } from '@pkgs/billing-root-shared-ts/membership';
import type { PlusMembershipOffer } from '@pkgs/billing-root-shared-ts/offer';
import { matchesOfferPriceHandle } from '@pkgs/billing-root-shared-ts/regional-pricing';
import { membershipStatusOf } from '@pkgs/billing-stripe-shared-ts/membership-status';
import {
  STRIPE_CATALOG_PRICE_METADATA_KEY,
  STRIPE_PRICE_VERSION_METADATA_KEY,
} from '@pkgs/billing-stripe-shared-ts/offer-reconcile';

export type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object';
}

export function asRecord(value: unknown): UnknownRecord | null {
  return isRecord(value) ? value : null;
}

export function readString(record: UnknownRecord, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readBoolean(record: UnknownRecord, key: string): boolean {
  return record[key] === true;
}

export function readNumber(
  record: UnknownRecord | null,
  key: string
): number | null {
  if (record === null) return null;
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function readId(record: UnknownRecord, key: string): string | null {
  const value = record[key];
  if (typeof value === 'string') return value.length > 0 ? value : null;
  const expanded = asRecord(value);
  return expanded === null ? null : readString(expanded, 'id');
}

function firstItem(subscription: UnknownRecord): UnknownRecord | null {
  const items = asRecord(subscription['items']);
  return Array.isArray(items?.['data']) ? asRecord(items['data'][0]) : null;
}

function readPeriodEndMs(subscription: UnknownRecord): number | null {
  const seconds =
    readNumber(firstItem(subscription), 'current_period_end') ??
    readNumber(subscription, 'current_period_end');
  return seconds === null ? null : seconds * 1000;
}

const CHANGE_TIMES = [
  'created',
  'trial_start',
  'canceled_at',
  'ended_at',
] as const;

export function stripeChangedAt(subscription: UnknownRecord) {
  const periodStart =
    readNumber(firstItem(subscription), 'current_period_start') ??
    readNumber(subscription, 'current_period_start');
  return changedAt(
    [
      periodStart,
      ...CHANGE_TIMES.map((key) => readNumber(subscription, key)),
    ].map((seconds) => (seconds === null ? null : seconds * 1000))
  );
}

function priceHandles(price: UnknownRecord): readonly string[] {
  const metadata = asRecord(price['metadata']);
  const handles: string[] = [];
  const lookupKey = readString(price, 'lookup_key');
  if (lookupKey !== null) handles.push(lookupKey);
  const catalogPriceId =
    metadata === null
      ? null
      : readString(metadata, STRIPE_CATALOG_PRICE_METADATA_KEY);
  if (catalogPriceId !== null) handles.push(catalogPriceId);
  return handles;
}

export function readOfferPriceKey(
  subscription: UnknownRecord,
  offer: PlusMembershipOffer
): string | null {
  const price = asRecord(firstItem(subscription)?.['price']);
  if (price === null) return null;
  for (const handle of priceHandles(price)) {
    for (const [key, spec] of Object.entries(offer.prices)) {
      if (matchesOfferPriceHandle(spec, handle)) return key;
    }
  }
  return null;
}

export type StripePriceFields = {
  readonly currency?: string;
  readonly unitAmountMinor?: number;
  readonly priceVersion?: string;
  readonly providerPriceId?: string;
};

export function readPriceFields(
  subscription: UnknownRecord
): StripePriceFields {
  const price = asRecord(firstItem(subscription)?.['price']);
  const metadata = price === null ? null : asRecord(price['metadata']);
  const currency =
    (price === null ? null : readString(price, 'currency')) ??
    readString(subscription, 'currency');
  const unitAmountMinor = readNumber(price, 'unit_amount');
  const priceVersion =
    metadata === null
      ? null
      : readString(metadata, STRIPE_PRICE_VERSION_METADATA_KEY);
  const providerPriceId = price === null ? null : readString(price, 'id');
  return {
    ...(currency === null ? {} : { currency: currency.toLowerCase() }),
    ...(unitAmountMinor === null ? {} : { unitAmountMinor }),
    ...(priceVersion === null ? {} : { priceVersion }),
    ...(providerPriceId === null ? {} : { providerPriceId }),
  };
}

function accessEndMs(
  subscription: UnknownRecord,
  ended: boolean
): number | null {
  const periodEndMs = readPeriodEndMs(subscription);
  const endedAtS = readNumber(subscription, 'ended_at');
  if (!ended || endedAtS === null) return periodEndMs;
  const endedAtMs = endedAtS * 1000;
  return periodEndMs === null ? endedAtMs : Math.min(periodEndMs, endedAtMs);
}

export function creditCentsFromCustomer(
  record: UnknownRecord | null
): number | undefined {
  if (record === null || record['object'] !== 'customer') return undefined;
  if (record['deleted'] === true) return 0;
  const balance = readNumber(record, 'balance');
  if (balance === null) return undefined;
  return Math.max(0, -Math.trunc(balance));
}

function membershipFor(
  subscription: UnknownRecord,
  status: Membership['status']
): Membership {
  return {
    status,
    periodEndMs: accessEndMs(subscription, status === 'ended'),
    endsAtPeriodEnd:
      status !== 'ended' && readBoolean(subscription, 'cancel_at_period_end'),
  };
}

export function toEndedMembership(subscription: UnknownRecord): Membership {
  return membershipFor(subscription, 'ended');
}

export function toCurrentMembership(subscription: UnknownRecord): Membership {
  return membershipFor(
    subscription,
    membershipStatusOf(readString(subscription, 'status') ?? '')
  );
}
