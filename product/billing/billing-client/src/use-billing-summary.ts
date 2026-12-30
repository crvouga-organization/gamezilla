import { createQuery } from '@platform/sync-engine-client/create-query';
import { billingSummary } from '@product/billing-shared/billing-summary-query';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';
import { type Accessor, createMemo } from 'solid-js';
import {
  subscriptionRowOf,
  summaryIsLoading,
  summaryTrialEligible,
} from './billing-summary-state';

export type MySubscriptionRow = {
  readonly row: Accessor<SubscriptionRow | null>;
  readonly loading: Accessor<boolean>;
  readonly trialEligible: Accessor<boolean>;
};

export function useMySubscriptionRow(): MySubscriptionRow {
  const summary = createQuery(billingSummary, () => ({}));
  return {
    row: createMemo(() => subscriptionRowOf(summary())),
    loading: createMemo(() => summaryIsLoading(summary())),
    trialEligible: createMemo(() => summaryTrialEligible(summary())),
  };
}
