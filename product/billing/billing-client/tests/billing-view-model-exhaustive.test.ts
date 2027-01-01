import { describe, expect, test } from 'bun:test';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';
import {
  type BillingNotice,
  type BillingPrimaryAction,
  type BillingView,
  type BillingViewInput,
  buildBillingView,
  CHECKOUT_CONFIRMING_MS,
  formatMinorUnits,
  type SubscriptionState,
} from '../src/billing-view-model';

const NOW = 1_770_000_000_000;
const GRACE = 7 * 86_400_000;

const VALID_STATES: ReadonlySet<SubscriptionState> = new Set<SubscriptionState>(
  [
    'loading',
    'none',
    'incomplete',
    'trialing',
    'active',
    'canceling',
    'delinquent',
    'ended',
  ]
);

const VALID_PRIMARIES: ReadonlySet<BillingPrimaryAction> =
  new Set<BillingPrimaryAction>(['subscribe', 'unlock', 'none']);

const VALID_NOTICES: ReadonlySet<BillingNotice> = new Set<BillingNotice>([
  'unavailable',
  'delinquent',
  'incomplete',
  'offline',
  'confirming',
  'unconfirmed',
  'unverified',
]);

const STATUSES: readonly (string | null)[] = [
  null,
  'incomplete',
  'trialing',
  'active',
  'delinquent',
  'ended',
  'corrupt_unknown_status',
];

const CURRENCIES: readonly (string | null | undefined)[] = [
  undefined,
  null,
  'usd',
  'jpy',
  'eur',
  '  GBP  ',
  '',
  '12',
  'INVALID_CURRENCY',
];

const PERIOD_ENDS: readonly (string | null)[] = [
  null,
  new Date(NOW + 5 * 86_400_000).toISOString(),
  new Date(NOW - 1000).toISOString(),
  new Date(NOW - GRACE - 1000).toISOString(),
  'not-a-date',
];

const CREDITS: readonly (number | string | null | undefined)[] = [
  undefined,
  null,
  0,
  700,
  -500,
  '350',
  'not-a-number',
  Number.NaN,
];

const CHECKOUT_RETURNS: readonly (number | null)[] = [
  null,
  NOW - 10_000,
  NOW - CHECKOUT_CONFIRMING_MS - 1000,
];

function makeRow(
  status: string,
  cancel: boolean,
  index: number
): SubscriptionRow {
  return {
    provider: 'stripe',
    status,
    price_key: 'subscription_monthly',
    currency: CURRENCIES[index % CURRENCIES.length],
    current_period_end: PERIOD_ENDS[index % PERIOD_ENDS.length] ?? null,
    cancel_at_period_end: cancel,
    credit_cents: CREDITS[index % CREDITS.length] ?? null,
    disputed_at: index % 3 === 0 ? new Date(NOW).toISOString() : null,
    confirmed_at: new Date(NOW - 1000).toISOString(),
  };
}

function assertDomainTypes(view: BillingView): void {
  expect(VALID_STATES.has(view.state)).toBe(true);
  expect(view.entitlement === 'none' || view.entitlement === 'active').toBe(
    true
  );
  expect(VALID_PRIMARIES.has(view.primary)).toBe(true);
  if (view.notice !== null) {
    expect(VALID_NOTICES.has(view.notice)).toBe(true);
  }
  expect(Number.isInteger(view.creditCents) && view.creditCents >= 0).toBe(
    true
  );
  if (view.currency !== null) {
    expect(/^[a-z]{3}$/.test(view.currency)).toBe(true);
  }
}

function assertCheckoutInvariants(
  input: BillingViewInput,
  view: BillingView
): void {
  if (!input.online) {
    expect(view.askProvider).toBe(false);
    expect(view.checkAgain).toBe(false);
  }
  if (
    input.canView &&
    input.canManage &&
    input.checkoutReturnedAtMs !== null &&
    (view.state === 'none' ||
      view.state === 'incomplete' ||
      view.state === 'ended')
  ) {
    const pending =
      input.nowMs < input.checkoutReturnedAtMs + CHECKOUT_CONFIRMING_MS;
    expect(view.notice).toBe(pending ? 'confirming' : 'unconfirmed');
    expect(view.checkAgain).toBe(!pending && input.online);
    expect(view.primary).toBe('none');
    expect(view.showPricing).toBe(false);
    expect(view.trialOffered).toBe(false);
  }
}

function assertActionInvariants(
  input: BillingViewInput,
  view: BillingView
): void {
  if (!input.canView) {
    expect(view.notice).toBe('unavailable');
    expect(view.primary).toBe('none');
    expect(view.showPricing).toBe(false);
    expect(view.manage).toBe(false);
  }
  if (view.state === 'loading' || view.state === 'none') {
    expect(view.disputed).toBe(false);
    expect(view.priceKey).toBeNull();
  }
  if (view.state === 'loading') {
    expect(view.primary).toBe('none');
    expect(view.manage).toBe(false);
  }
  expect(view.unlockLabel !== null).toBe(view.primary === 'unlock');
  if (view.entitlement === 'active' && view.state !== 'ended') {
    expect(view.primary).toBe('none');
  }
}

function inputForBitmask(
  flags: number,
  checkoutReturnedAtMs: number | null,
  status: string | null,
  index: number
): BillingViewInput {
  const canView = (flags & 1) !== 0;
  const canSubscribe = (flags & 2) !== 0;
  const canManage = (flags & 4) !== 0;
  const online = (flags & 8) !== 0;
  const loading = (flags & 16) !== 0;
  const cancel = (flags & 32) !== 0;
  const row = status === null ? null : makeRow(status, cancel, index);
  return {
    canView,
    canSubscribe,
    canManage,
    subscribeUnlockLabel: canSubscribe ? null : 'Sign in',
    hasCustomer: row !== null,
    row,
    trialEligible: row === null && index % 2 === 0,
    nowMs: NOW,
    graceMs: GRACE,
    confirmedAtMs: NOW - 1000,
    online,
    loading,
    checkoutReturnedAtMs,
  };
}

describe('buildBillingView total state space', () => {
  test('every reachable combination of permissions, connectivity, loading, checkout return, and row state is defined and non-contradictory', () => {
    let checked = 0;
    for (let flags = 0; flags < 64; flags++) {
      for (const checkoutReturnedAtMs of CHECKOUT_RETURNS) {
        for (const status of STATUSES) {
          const input = inputForBitmask(
            flags,
            checkoutReturnedAtMs,
            status,
            checked
          );
          const view = buildBillingView(input);
          assertDomainTypes(view);
          assertActionInvariants(input, view);
          assertCheckoutInvariants(input, view);
          expect(
            formatMinorUnits(view.creditCents, view.currency ?? 'usd', 'en-US')
              .length
          ).toBeGreaterThan(0);
          checked++;
        }
      }
    }
    expect(checked).toBe(64 * CHECKOUT_RETURNS.length * STATUSES.length);
  });

  test('formatMinorUnits never throws on malformed currency codes or non-finite amounts', () => {
    for (const currency of CURRENCIES) {
      const code = currency ?? '';
      expect(formatMinorUnits(700, code, 'en-US').length).toBeGreaterThan(0);
      expect(
        formatMinorUnits(Number.NaN, code, 'en-US').length
      ).toBeGreaterThan(0);
      expect(
        formatMinorUnits(Number.POSITIVE_INFINITY, code, 'en-US').length
      ).toBeGreaterThan(0);
    }
  });
});
