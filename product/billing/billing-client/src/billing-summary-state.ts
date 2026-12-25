import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import type { BillingSummaryValue } from '@product/billing-shared/billing-summary-query';
import { governingRow } from '@product/billing-shared/governing-row';
import type { MembershipRow } from '@product/billing-shared/membership-row';

export function membershipRowOf(
  state: QueryState<BillingSummaryValue>
): MembershipRow | null {
  switch (state.availability) {
    case 'available': {
      const { membership } = state.value;
      return governingRow(membership === null ? [] : [membership]);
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
