import { subscriptionStatusOf } from '@platform/payments-stripe-shared/subscription-status';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  billingProviders,
  customerAt,
  providerSubscriptions,
  subscriptionProviderOf,
  subscriptionStripe,
  subscriptionsEverywhere,
} from './billing-provider-driver';

export async function paymentFacts(
  s: ProductHarness,
  accountId: string
): Promise<{
  readonly credit: number;
  readonly cardDeclines: boolean;
  readonly expired: boolean;
}> {
  const provider = await subscriptionProviderOf(s, accountId);
  const customerId = await customerAt(s, accountId, provider);
  if (customerId === null)
    return { credit: 0, cardDeclines: false, expired: false };
  const stripe = subscriptionStripe(s, provider);
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted)
    throw new Error('Subscription refers to a deleted customer');
  const [subscription] = await providerSubscriptions(customerId, stripe);
  const method =
    subscription?.default_payment_method ??
    customer.invoice_settings.default_payment_method;
  const paymentMethod =
    typeof method === 'string'
      ? await stripe.paymentMethods.retrieve(method)
      : method;
  return {
    credit: Math.max(0, -customer.balance),
    expired: paymentMethod?.card?.last4 === '0069',
    cardDeclines: ['0341', '0069'].includes(paymentMethod?.card?.last4 ?? ''),
  };
}

export async function newestOpenCheckout(
  s: ProductHarness,
  accountId: string
): Promise<string | null> {
  const provider = billingProviders(s).checkout();
  const customer = await customerAt(s, accountId, provider);
  if (customer === null) return null;
  const open = await provider.stripe.checkout.sessions.list({
    customer,
    status: 'open',
    limit: 100,
  });
  const newest = [...open.data].sort((a, b) => b.created - a.created)[0];
  return newest?.id ?? null;
}

export async function checkoutTakesPayment(
  s: ProductHarness,
  checkoutId: string
): Promise<boolean> {
  for (const provider of billingProviders(s).all()) {
    const found = await provider.stripe.checkout.sessions
      .retrieve(checkoutId)
      .catch(() => null);
    if (found !== null) return found.status === 'open';
  }
  throw new Error(`billing: no provider holds checkout ${checkoutId}`);
}

export async function subscriptionsCharged(
  s: ProductHarness,
  accountId: string
): Promise<number> {
  const everywhere = await subscriptionsEverywhere(s, accountId);
  return everywhere
    .flatMap((at) => at.subscriptions)
    .filter((sub) => subscriptionStatusOf(sub.status) !== 'ended').length;
}
