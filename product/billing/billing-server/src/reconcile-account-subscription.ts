import type {
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionListPage,
} from '@platform/payments-shared/subscription';
import type { BillingRouteDeps } from '@product/billing-shared/billing-route-deps';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { SubscriptionRepository } from '@product/billing-shared/subscription-repository';
import { readBillingGracePeriodMs } from '@product/permissions-shared/read-access';
import { SUBSCRIPTION_TABLES, transactWith } from './billing-changes';
import { reconcileSubscriptionChange } from './reconcile-subscription-change';

export type ReconcileAccountSubscriptionResult =
  | { readonly kind: 'live' }
  | { readonly kind: 'none' }
  | { readonly kind: 'unavailable' };

type Reading = {
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
};

type ProviderReadings = {
  readonly live: Reading | null;
  readonly known: readonly Reading[];
};

const SUBSCRIPTIONS_PER_CUSTOMER_PAGE = 100;
const MAX_SUBSCRIPTION_PAGES = 10_000;

class ProviderUnavailable extends Error {}

async function fromProvider<T>(
  deps: BillingRouteDeps,
  provider: SubscriptionBilling,
  read: () => Promise<T>
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    deps.log.error('billing subscription refresh: provider unavailable', {
      provider: provider.provider,
      errorType: error instanceof Error ? error.name : typeof error,
    });
    throw new ProviderUnavailable();
  }
}

function ownedBy(
  provider: SubscriptionBilling,
  customerId: string,
  change: SubscriptionChange | null
): change is SubscriptionChange {
  return (
    change !== null &&
    change.provider === provider.provider &&
    change.customerId === customerId
  );
}

async function readProvider(args: {
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly customerId: string;
}): Promise<ProviderReadings> {
  const { deps, provider, customerId } = args;
  const liveReadAtMs = deps.clock.now();
  const live = await fromProvider(deps, provider, () =>
    provider.readLiveSubscription(customerId)
  );
  const ownLive = ownedBy(provider, customerId, live)
    ? { change: live, readAtMs: liveReadAtMs }
    : null;
  const stored = await new SubscriptionRepository(
    deps.getSqlClient()
  ).unendedSubscriptionIds(args.accountId, provider.provider);
  const known: Reading[] = [];
  for (const subscriptionId of stored) {
    if (subscriptionId === ownLive?.change.subscriptionId) continue;
    const readAtMs = deps.clock.now();
    const change = await fromProvider(deps, provider, () =>
      provider.readSubscription(subscriptionId)
    );
    if (ownedBy(provider, customerId, change)) known.push({ change, readAtMs });
  }
  const unrecorded = await readEndedSubscriptions({
    ...args,
    skip: new Set([
      ...stored,
      ...(ownLive === null ? [] : [ownLive.change.subscriptionId]),
    ]),
  });
  return { live: ownLive, known: [...known, ...unrecorded] };
}

async function readEndedSubscriptions(args: {
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly customerId: string;
  readonly skip: ReadonlySet<string>;
}): Promise<readonly Reading[]> {
  const { deps, provider, customerId } = args;
  const endedSinceMs =
    deps.clock.now() - (await readBillingGracePeriodMs(deps.getSqlClient()));
  const readings: Reading[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < MAX_SUBSCRIPTION_PAGES; pages++) {
    const page: SubscriptionListPage = await fromProvider(deps, provider, () =>
      provider.listSubscriptions({
        cursor,
        limit: SUBSCRIPTIONS_PER_CUSTOMER_PAGE,
        endedSinceMs,
        customerId,
      })
    );
    for (const listing of page.subscriptions) {
      if (args.skip.has(listing.subscriptionId)) continue;
      const readAtMs = deps.clock.now();
      const change = await fromProvider(deps, provider, () =>
        provider.readSubscription(listing.subscriptionId)
      );
      if (ownedBy(provider, customerId, change))
        readings.push({ change, readAtMs });
    }
    cursor = page.cursor;
    if (cursor === null) return readings;
  }
  throw new Error('the provider never finished listing subscriptions');
}

async function project(args: {
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly reading: Reading;
}): Promise<boolean> {
  const { deps, provider } = args;
  const { change, readAtMs } = args.reading;
  const reconciliation = await reconcileSubscriptionChange({
    transact: transactWith(deps.getSqlClient(), () => deps.clock.now()),
    clock: deps.clock,
    createId: deps.createId,
    provider,
    change,
    readAtMs,
    read: () => provider.readSubscription(change.subscriptionId),
    accountHint: args.accountId,
  });
  return reconciliation.kind === 'projected' && reconciliation.applied;
}

type ProviderOutcome = {
  readonly live: boolean;
  readonly applied: boolean;
  readonly unavailable: boolean;
};

const NOT_LINKED: ProviderOutcome = {
  live: false,
  applied: false,
  unavailable: false,
};

const UNAVAILABLE: ProviderOutcome = {
  live: false,
  applied: false,
  unavailable: true,
};

async function projectKnown(args: {
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly readings: readonly Reading[];
}): Promise<boolean> {
  const { deps, provider, accountId, readings } = args;
  let applied = false;
  for (const reading of readings) {
    const projected = await project({ deps, provider, accountId, reading });
    applied = projected || applied;
  }
  return applied;
}

async function reconcileProvider(args: {
  readonly deps: BillingRouteDeps;
  readonly links: CustomerLinks;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
}): Promise<ProviderOutcome> {
  const { deps, links, provider, accountId } = args;
  const customerId = await links.customerOf(accountId, provider.provider);
  if (customerId === null) return NOT_LINKED;
  let readings: ProviderReadings;
  try {
    readings = await readProvider({ deps, provider, accountId, customerId });
  } catch (error) {
    if (!(error instanceof ProviderUnavailable)) throw error;
    return UNAVAILABLE;
  }
  const appliedKnown = await projectKnown({
    deps,
    provider,
    accountId,
    readings: readings.known,
  });
  if (readings.live === null) {
    return { live: false, applied: appliedKnown, unavailable: false };
  }
  const projected = await project({
    deps,
    provider,
    accountId,
    reading: readings.live,
  });
  return {
    live: projected,
    applied: projected || appliedKnown,
    unavailable: false,
  };
}

export async function reconcileAccountSubscription(args: {
  readonly deps: BillingRouteDeps;
  readonly accountId: string;
}): Promise<ReconcileAccountSubscriptionResult> {
  const { deps, accountId } = args;
  const links = new CustomerLinks(deps.getSqlClient());
  let unavailable = false;
  let live = false;
  let applied = false;
  for (const provider of deps.billing?.byId.values() ?? []) {
    const outcome = await reconcileProvider({
      deps,
      links,
      provider,
      accountId,
    });
    unavailable = unavailable || outcome.unavailable;
    live = live || outcome.live;
    applied = applied || outcome.applied;
  }
  if (applied) {
    await deps.notifyUser(
      accountId,
      'billing:subscription',
      SUBSCRIPTION_TABLES
    );
  }
  if (live) return { kind: 'live' };
  return { kind: unavailable ? 'unavailable' : 'none' };
}
