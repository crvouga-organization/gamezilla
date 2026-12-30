import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import type { BillingSummaryValue } from '@product/billing-shared/billing-summary-query';
import { governingRow } from '@product/billing-shared/governing-row';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';

export function subscriptionRowOf(
  state: QueryState<BillingSummaryValue>
): SubscriptionRow | null {
  switch (state.availability) {
    case 'available': {
      const { subscription } = state.value;
      return governingRow(subscription === null ? [] : [subscription]);
    }
    case 'reading':
    case 'not_downloaded':
    case 'denied':
      return null;
  }
}

export function summaryIsLoading(
  state: QueryState<BillingSummaryValue>
): boolean {
  switch (state.availability) {
    case 'reading':
      return true;
    case 'not_downloaded':
      return state.sync.kind === 'synced' || state.sync.kind === 'refreshing';
    case 'available':
    case 'denied':
      return false;
  }
}

export function summaryTrialEligible(
  state: QueryState<BillingSummaryValue>
): boolean {
  switch (state.availability) {
    case 'available':
      return state.value.trialEligible === true;
    case 'reading':
    case 'not_downloaded':
    case 'denied':
      return false;
  }
}
