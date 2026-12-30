import { assert } from '@platform/assert-shared/singleton';
import { BILLING_OPERATION_REJECTIONS } from '@product/billing-shared/billing-operations';

export type BillingRequestFailure =
  | 'has_subscription'
  | 'provider_unavailable'
  | 'expired'
  | 'failed';

export class BillingRequestError extends Error {
  constructor(
    readonly failure: BillingRequestFailure,
    message: string
  ) {
    assert.nonEmptyString(failure, 'billing request error requires failure');
    assert.nonEmptyString(message, 'billing request error requires message');
    super(message);
    this.name = 'BillingRequestError';
  }
}

export function billingFailureOfRejection(code: string): BillingRequestFailure {
  if (code === BILLING_OPERATION_REJECTIONS.hasSubscription)
    return 'has_subscription';
  if (
    code === BILLING_OPERATION_REJECTIONS.subscriptionPending ||
    code === BILLING_OPERATION_REJECTIONS.providerUnavailable ||
    code === BILLING_OPERATION_REJECTIONS.providerNoUrl
  )
    return 'provider_unavailable';
  return 'failed';
}

export function billingFailureIn(error: unknown): BillingRequestFailure | null {
  return error instanceof BillingRequestError ? error.failure : null;
}
