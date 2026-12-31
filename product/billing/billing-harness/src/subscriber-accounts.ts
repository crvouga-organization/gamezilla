import { HARNESS_FIRST_BILLING_PROVIDER } from '@product/app-module-shared/billing-fixtures';
import { billingCustomerLinkProvider } from '@product/auth-shared/external-account-providers';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import type {
  HarnessBillingProvider,
  HarnessBillingProviders,
} from '@product/test-world-harness/billing';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import type Stripe from 'stripe';

export const ENDED_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'unpaid',
  'incomplete_expired',
]);

export function billingProviders(s: ProductHarness): HarnessBillingProviders {
  const providers = s.harness.billing;
  if (providers === null) {
    throw new Error('billing: this harness composes no payment provider');
  }
  return providers;
}

export function subscriptionStripe(
  s: ProductHarness,
  provider: HarnessBillingProvider
): Stripe {
  return provider.id === HARNESS_FIRST_BILLING_PROVIDER
    ? (productExtra(s).stackStripe ?? provider.stripe)
    : provider.stripe;
}

export async function customerAt(
  s: ProductHarness,
  accountId: string,
  provider: HarnessBillingProvider
): Promise<string | null> {
  return await new ExternalAccountRepository(
    s.harness.serverSql.sqlClient
  ).readExternalAccountId(accountId, billingCustomerLinkProvider(provider.id));
}

export async function subscriptionProviderOf(
  s: ProductHarness,
  accountId: string
): Promise<HarnessBillingProvider> {
  const providers = billingProviders(s);
  for (const provider of providers.all()) {
    const customer = await customerAt(s, accountId, provider);
    if (customer === null) continue;
    const latest = (
      await providerSubscriptions(customer, subscriptionStripe(s, provider))
    )[0];
    if (latest !== undefined && !ENDED_STATUSES.has(latest.status)) {
      return provider;
    }
  }
  return providers.checkout();
}

export async function customerOf(
  s: ProductHarness,
  accountId: string,
  provider?: HarnessBillingProvider
): Promise<string> {
  const at = provider ?? (await subscriptionProviderOf(s, accountId));
  const customer = await customerAt(s, accountId, at);
  if (customer === null) {
    throw new Error(`billing: ${accountId} has no customer at ${at.id}`);
  }
  return customer;
}

export async function providerSubscriptions(
  customer: string,
  stripe: Stripe
): Promise<readonly Stripe.Subscription[]> {
  const list = await stripe.subscriptions.list({
    customer,
    status: 'all',
    limit: 100,
  });
  return list.data;
}

export async function subscriptionsEverywhere(
  s: ProductHarness,
  accountId: string
): Promise<
  readonly {
    readonly provider: HarnessBillingProvider;
    readonly subscriptions: readonly Stripe.Subscription[];
  }[]
> {
  const found = [];
  for (const provider of billingProviders(s).all()) {
    const customer = await customerAt(s, accountId, provider);
    if (customer === null) continue;
    found.push({
      provider,
      subscriptions: await providerSubscriptions(
        customer,
        subscriptionStripe(s, provider)
      ),
    });
  }
  return found;
}
