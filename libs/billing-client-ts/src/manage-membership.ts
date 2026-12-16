import type { StoreBillingPort } from '@pkgs/billing-root-shared-ts/store-billing-port';

export type ManageMembershipDeps = {
  readonly storeBilling: StoreBillingPort | undefined;
  readonly hostedBillingAvailable: boolean;
  readonly membershipProvider: string | null;
  readonly openPortal: () => Promise<void>;
};

export function manageMembership(deps: ManageMembershipDeps): Promise<void> {
  const { storeBilling, membershipProvider } = deps;
  if (storeBilling === undefined) return deps.openPortal();
  const soldByStore =
    membershipProvider === null
      ? !deps.hostedBillingAvailable
      : membershipProvider === storeBilling.provider;
  return soldByStore ? storeBilling.openManagement() : deps.openPortal();
}

export function billingReturnOrigin(args: {
  readonly appOrigin: string;
  readonly hostedBillingAvailable: boolean;
  readonly webOrigin: string;
}): string {
  return args.hostedBillingAvailable ? args.appOrigin : args.webOrigin;
}
