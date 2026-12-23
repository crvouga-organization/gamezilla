import { billingSummary } from '@product/billing-shared/billing-summary-query';
import type { MembershipRow } from '@product/billing-shared/membership-row';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo } from 'solid-js';
import {
  membershipRowOf,
  summaryIsLoading,
  summaryTrialEligible,
} from './billing-summary-state';

export type MyMembershipRow = {
  readonly row: Accessor<MembershipRow | null>;
  readonly loading: Accessor<boolean>;
  readonly trialEligible: Accessor<boolean>;
};

export function useMyMembershipRow(): MyMembershipRow {
  const summary = createQuery(billingSummary, () => ({}));
  return {
    row: createMemo(() => membershipRowOf(summary())),
    loading: createMemo(() => summaryIsLoading(summary())),
    trialEligible: createMemo(() => summaryTrialEligible(summary())),
  };
}
