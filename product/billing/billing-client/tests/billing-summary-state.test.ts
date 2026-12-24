import { describe, expect, test } from 'bun:test';
import type {
  QueryState,
  SyncState,
} from '@platform/sync-engine-snapshots-client/query-state';
import {
  membershipRowOf,
  summaryIsLoading,
  summaryTrialEligible,
} from '@product/billing-client/billing-summary-state';
import type { BillingSummaryValue } from '@product/billing-shared/billing-summary-query';

const FRESH = {
  validatedAtMs: 0,
  ageMs: 0,
  sourceAsOfMs: null,
  status: 'fresh',
} as const;

function available(
  value: BillingSummaryValue,
  sync: SyncState = { kind: 'synced' }
): QueryState<BillingSummaryValue> {
  return {
    availability: 'available',
    value,
    freshness: FRESH,
    sync,
    pendingWrites: 0,
  };
}

const ACTIVE: BillingSummaryValue = {
  confirmedBy: 'materialized',
  membership: {
    status: 'active',
    price_key: 'subscription_monthly',
    current_period_end: '2999-01-01T00:00:00.000Z',
    cancel_at_period_end: false,
    credit_cents: null,
    confirmed_at: null,
  },
};

describe('the billing screen reads one query state', () => {
  test('an available summary yields its membership row, empty or not', () => {
    expect(membershipRowOf(available(ACTIVE))?.status).toBe('active');
    expect(
      membershipRowOf(
        available({ membership: null, confirmedBy: 'materialized' })
      )
    ).toBeNull();
  });

  test('loading is only the time before the first answer', () => {
    expect(summaryIsLoading({ availability: 'reading' })).toBe(true);
    expect(
      summaryIsLoading({
        availability: 'not_downloaded',
        sync: { kind: 'refreshing' },
      })
    ).toBe(true);
    expect(summaryIsLoading(available(ACTIVE))).toBe(false);
    expect(summaryIsLoading({ availability: 'denied' })).toBe(false);
  });

  test('a never-downloaded summary offline or failed is not shown as loading forever', () => {
    expect(
      summaryIsLoading({
        availability: 'not_downloaded',
        sync: { kind: 'offline' },
      })
    ).toBe(false);
    expect(
      summaryIsLoading({
        availability: 'not_downloaded',
        sync: { kind: 'failed', reason: 'error' },
      })
    ).toBe(false);
  });

  test('a free trial is left only when the server said so', () => {
    const none = { membership: null, confirmedBy: 'materialized' } as const;
    const told = (trialEligible: boolean) =>
      summaryTrialEligible(available({ ...none, trialEligible }));
    expect([told(true), told(false)]).toEqual([true, false]);
    expect(summaryTrialEligible(available(none))).toBe(false);
    expect(summaryTrialEligible({ availability: 'reading' })).toBe(false);
    expect(summaryTrialEligible({ availability: 'denied' })).toBe(false);
    expect(
      summaryTrialEligible({
        availability: 'not_downloaded',
        sync: { kind: 'offline' },
      })
    ).toBe(false);
  });

  test('a cached summary stays available while it refreshes or the network is gone', () => {
    const refreshing = available(ACTIVE, { kind: 'refreshing' });
    expect(membershipRowOf(refreshing)?.status).toBe('active');
    expect(summaryIsLoading(refreshing)).toBe(false);
  });
});
