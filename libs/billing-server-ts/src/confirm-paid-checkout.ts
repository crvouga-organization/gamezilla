import type { BillingRouteDeps } from '@libs/billing-shared-ts/billing-route-deps';
import { CustomerLinks } from '@libs/billing-shared-ts/customer-links';
import { isSubscriptionLive } from '@pkgs/billing-root-shared-ts/precedence';
import type { SubscriptionBilling } from '@pkgs/billing-root-shared-ts/subscription';
import { BILLING_LIFECYCLE_METRICS } from '@pkgs/observability-root-shared-ts/billing-metrics';
import { createMetric } from '@pkgs/observability-root-shared-ts/metric-contract';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  applyCurrentMembership,
  transactWith,
} from './apply-membership-change';

export type ConfirmPaidCheckoutResult =
  | { readonly kind: 'confirmed' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'taken' }
  | { readonly kind: 'unavailable' };

type PaidCheckout = NonNullable<
  Awaited<ReturnType<SubscriptionBilling['readPaidCheckout']>>
>;

type PaidRead =
  | { readonly kind: 'read'; readonly paid: PaidCheckout | null }
  | { readonly kind: 'unavailable' };

async function readPaid(
  deps: BillingRouteDeps,
  provider: SubscriptionBilling,
  sessionId: string
): Promise<PaidRead> {
  try {
    return { kind: 'read', paid: await provider.readPaidCheckout(sessionId) };
  } catch (error) {
    deps.log.error('billing checkout return: provider unavailable', {
      provider: provider.provider,
      errorType: error instanceof Error ? error.name : typeof error,
    });
    return { kind: 'unavailable' };
  }
}

function screenPaid(
  accountId: string,
  paid: PaidCheckout
): ConfirmPaidCheckoutResult | null {
  if (paid.accountId !== null && paid.accountId !== accountId) {
    return { kind: 'taken' };
  }
  if (!isSubscriptionLive(paid.change.membership.status)) {
    return { kind: 'unknown' };
  }
  return null;
}

async function ownedByAnother(
  links: CustomerLinks,
  provider: SubscriptionBilling['provider'],
  accountId: string,
  customerId: string
): Promise<boolean> {
  const owner = await links.accountOf(provider, customerId);
  return owner !== null && owner !== accountId;
}

async function linkNewCustomer(args: {
  readonly sql: SqlClient;
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling['provider'];
  readonly accountId: string;
  readonly customerId: string;
}): Promise<boolean> {
  const { sql, deps, provider, accountId, customerId } = args;
  const outcome = await sql.transaction((tx) =>
    new CustomerLinks(tx).link({
      accountId,
      provider,
      customerId,
      now: () => deps.clock.now(),
      createId: deps.createId,
    })
  );
  if (outcome.kind === 'taken') return true;
  return outcome.kind === 'already' && outcome.customerId !== customerId;
}

async function applyAndNotify(args: {
  readonly deps: BillingRouteDeps;
  readonly sql: SqlClient;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly paid: PaidCheckout;
  readonly readAtMs: number;
}): Promise<void> {
  const { deps, sql, provider, accountId, paid, readAtMs } = args;
  const applied = await applyCurrentMembership({
    transact: transactWith(sql),
    clock: deps.clock,
    accountId,
    change: paid.change,
    readAtMs,
    read: () => provider.readSubscription(paid.change.subscriptionId),
  });
  if (applied) {
    await deps.notifyUser(accountId, 'billing:membership', [
      'billing_subscriptions',
    ]);
  }
}

async function checkCustomerRebind(
  links: CustomerLinks,
  provider: SubscriptionBilling,
  accountId: string,
  customerId: string
): Promise<'keep' | 'rebind' | 'taken' | 'unavailable'> {
  const held = await links.customerOf(accountId, provider.provider);
  if (held === null) return 'keep';
  if (held === customerId) return 'keep';
  if (provider.provider !== 'google') return 'taken';
  try {
    const prior = await provider.readLiveSubscription(held);
    return prior !== null ? 'taken' : 'rebind';
  } catch {
    return 'unavailable';
  }
}

async function ensureCustomerLink(args: {
  readonly sql: ReturnType<BillingRouteDeps['getSqlClient']>;
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly customerId: string;
}): Promise<'ok' | 'taken' | 'unavailable'> {
  const { sql, deps, provider, accountId, customerId } = args;
  const links = new CustomerLinks(sql);
  const rebindState = await checkCustomerRebind(
    links,
    provider,
    accountId,
    customerId
  );
  if (rebindState === 'taken' || rebindState === 'unavailable') {
    return rebindState;
  }
  if (await ownedByAnother(links, provider.provider, accountId, customerId)) {
    return 'taken';
  }
  const held = await links.customerOf(accountId, provider.provider);
  if (held === null) {
    const taken = await linkNewCustomer({
      sql,
      deps,
      provider: provider.provider,
      accountId,
      customerId,
    });
    if (taken) return 'taken';
    await deps.notifyUser(accountId, 'billing:customer', [
      'auth_external_accounts',
    ]);
  } else if (rebindState === 'rebind') {
    await sql.transaction((tx) =>
      new CustomerLinks(tx).rebind({
        accountId,
        provider: provider.provider,
        customerId,
        now: () => deps.clock.now(),
      })
    );
    await deps.notifyUser(accountId, 'billing:customer', [
      'auth_external_accounts',
    ]);
  }
  return 'ok';
}

export async function confirmPaidCheckout(args: {
  readonly deps: BillingRouteDeps;
  readonly provider: SubscriptionBilling;
  readonly accountId: string;
  readonly sessionId: string;
}): Promise<ConfirmPaidCheckoutResult> {
  const { deps, provider, accountId, sessionId } = args;
  const readAtMs = deps.clock.now();
  const read = await readPaid(deps, provider, sessionId);
  if (read.kind === 'unavailable') return { kind: 'unavailable' };
  const paid = read.paid;
  if (paid === null) return { kind: 'unknown' };
  const screened = screenPaid(accountId, paid);
  if (screened !== null) return screened;
  const sql = deps.getSqlClient();
  const linked = await ensureCustomerLink({
    sql,
    deps,
    provider,
    accountId,
    customerId: paid.change.customerId,
  });
  if (linked !== 'ok') return { kind: linked };
  await applyAndNotify({ deps, sql, provider, accountId, paid, readAtMs });
  await provider.acknowledgePaidCheckout?.(sessionId);
  createMetric(BILLING_LIFECYCLE_METRICS.checkoutConfirmed)(1, {});
  return { kind: 'confirmed' };
}
