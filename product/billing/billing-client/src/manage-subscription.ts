import type { StoreBillingPort } from '@platform/payments-shared/store-billing-port';

export type ManageSubscriptionDeps = {
  readonly storeBilling: StoreBillingPort | undefined;
  readonly hostedBillingAvailable: boolean;
  readonly subscriptionProvider: string | null;
  readonly openPortal: () => Promise<void>;
};

export function manageSubscription(
  deps: ManageSubscriptionDeps
): Promise<void> {
  const { storeBilling, subscriptionProvider } = deps;
  if (storeBilling === undefined) return deps.openPortal();
  const soldByStore =
    subscriptionProvider === null
      ? !deps.hostedBillingAvailable
      : subscriptionProvider === storeBilling.provider;
  return soldByStore ? storeBilling.openManagement() : deps.openPortal();
}

export function billingReturnOrigin(args: {
  readonly appOrigin: string;
  readonly hostedBillingAvailable: boolean;
  readonly webOrigin: string;
}): string {
  return args.hostedBillingAvailable ? args.appOrigin : args.webOrigin;
}
