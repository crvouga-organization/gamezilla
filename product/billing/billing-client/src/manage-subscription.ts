import type {
  StoreBillingPort,
  StorePurchaseProof,
} from '@platform/payments-shared/offer';
import type { WhilePersonDecides } from '@platform/ui-semantic-client/semantic-action';
import type { CheckoutReturn } from './checkout-return';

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

export function confirmForRestore(args: {
  readonly confirm: StoreVisit['confirm'];
  readonly accountId: () => string;
  readonly checkoutReturn: Pick<CheckoutReturn, 'returnedAtMs' | 'mark'>;
  readonly now: () => number;
}): StoreVisit['confirm'] {
  const owner = args.accountId();
  return async (token, provider) => {
    if (!owner || args.accountId() !== owner) return false;
    const confirmed = await args.confirm(token, provider);
    if (!confirmed || args.accountId() !== owner) return false;
    if (args.checkoutReturn.returnedAtMs() === null) {
      args.checkoutReturn.mark(args.now());
    }
    return true;
  };
}

export type StoreRestoreResult = 'empty' | 'restored';

export class StoreRestoreError extends Error {
  constructor(readonly partial: boolean) {
    super('Could not restore every store purchase');
  }
}

async function restorePurchase(
  visit: StoreVisit,
  proof: StorePurchaseProof
): Promise<boolean> {
  const { storeBilling } = visit;
  if (proof.provider !== storeBilling.provider) return false;
  try {
    const confirmed = await visit.confirm(proof.token, storeBilling.provider);
    if (!confirmed) return false;
    await storeBilling.finishTransaction(proof);
    return true;
  } catch {
    return false;
  }
}

export async function restoreFromStore(
  visit: StoreVisit
): Promise<StoreRestoreResult> {
  const purchases = await visit.whilePersonDecides(
    visit.storeBilling.restore()
  );
  let restored = 0;
  for (const proof of purchases) {
    if (await restorePurchase(visit, proof)) restored += 1;
  }
  visit.refresh();
  if (restored < purchases.length) throw new StoreRestoreError(restored > 0);
  return restored === 0 ? 'empty' : 'restored';
}

export function billingReturnOrigin(args: {
  readonly appOrigin: string;
  readonly hostedBillingAvailable: boolean;
  readonly webOrigin: string;
}): string {
  return args.hostedBillingAvailable ? args.appOrigin : args.webOrigin;
}
