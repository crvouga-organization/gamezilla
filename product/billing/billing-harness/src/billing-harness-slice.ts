import { BILLING_CLIENT } from '@product/billing-client/sub-client';
import { createBillingServer } from '@product/billing-server/sub-server';
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { BILLING_SUB } from '@product/billing-shared/sub';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import {
  agePaymentRetention,
  makeMembershipPayment,
  pauseCancellation,
  paymentAfterDeletion,
  resumeCancellation,
} from './account-privacy';
import { BILLING_HARNESS_ACTIONS } from './billing-actions';
import {
  setupCancellationFeedback,
  shareCancellationFeedback,
  showSavedCancellationFeedback,
} from './cancellation-feedback';

export const BILLING_HARNESS_SLICE: HarnessSlice = {
  name: 'billing',
  sub: BILLING_SUB,
  client: BILLING_CLIENT,
  server: (deps) => createBillingServer(deps.billing, deps.externalReads),
  billingOffer: PLUS_MEMBERSHIP_OFFER,
  actions: [
    setupCancellationFeedback,
    shareCancellationFeedback,
    showSavedCancellationFeedback,
    ...BILLING_HARNESS_ACTIONS,
    pauseCancellation,
    resumeCancellation,
    paymentAfterDeletion,
    agePaymentRetention,
    makeMembershipPayment,
  ],
};
