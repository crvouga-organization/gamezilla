import type { StoreBillingPort } from '@platform/payments-shared/store-billing-port';
import type { WhilePersonDecides } from '@platform/ui-semantic-client/semantic-action';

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

type StoreVisit = {
  readonly storeBilling: Pick<
    StoreBillingPort,
    'provider' | 'purchase' | 'restore' | 'finishTransaction'
  >;
  readonly confirm: (token: string, provider?: string) => Promise<boolean>;
  readonly refresh: () => void;
  readonly whilePersonDecides: WhilePersonDecides;
};

export async function buyInStore(
  visit: StoreVisit & {
    readonly accountId: string;
    readonly priceKey: string;
  }
): Promise<void> {
  const { storeBilling, accountId, priceKey } = visit;
  const proof = await visit.whilePersonDecides(
    storeBilling.purchase({ priceKey, accountId })
  );
  if (proof === null) return;
  const confirmed = await visit.confirm(proof.token, storeBilling.provider);
  if (confirmed) await storeBilling.finishTransaction(proof);
  visit.refresh();
}

export async function restoreFromStore(visit: StoreVisit): Promise<void> {
  const { storeBilling } = visit;
  const purchases = await visit.whilePersonDecides(storeBilling.restore());
  for (const proof of purchases) {
    const confirmed = await visit.confirm(proof.token, storeBilling.provider);
    if (confirmed) await storeBilling.finishTransaction(proof);
  }
  visit.refresh();
}

export function billingReturnOrigin(args: {
  readonly appOrigin: string;
  readonly hostedBillingAvailable: boolean;
  readonly webOrigin: string;
}): string {
  return args.hostedBillingAvailable ? args.appOrigin : args.webOrigin;
}
