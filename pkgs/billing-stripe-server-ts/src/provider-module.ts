import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@pkgs/billing-root-shared-ts/provider-module';
import type { SubscriptionBilling } from '@pkgs/billing-root-shared-ts/subscription';
import { billingStripeSecretDefs } from '@pkgs/billing-stripe-shared-ts/secret-defs';
import {
  StripeBindingKeys,
  StripeSecretKeys,
} from '@pkgs/billing-stripe-shared-ts/secret-keys';
import type { StripeSubscriptionTransport } from './stripe-subscription';

const STRIPE_PROVIDER = 'stripe';

async function transportOf(
  env: Pick<SubscriptionProviderEnv, 'readSecret' | 'fetch'>
): Promise<StripeSubscriptionTransport> {
  const origin = await env.readSecret(StripeBindingKeys.apiOrigin);
  return origin === null ? { fetch: env.fetch } : { origin, fetch: env.fetch };
}

class LazyStripeSubscriptionBilling implements SubscriptionBilling {
  readonly provider = STRIPE_PROVIDER;
  private pending: Promise<SubscriptionBilling> | undefined;

  constructor(private readonly load: () => Promise<SubscriptionBilling>) {}

  private billing(): Promise<SubscriptionBilling> {
    assert.ok(
      typeof this.load === 'function',
      'lazy Stripe billing loader must be a function'
    );
    this.pending ??= this.load().catch((error: unknown) => {
      this.pending = undefined;
      throw error;
    });
    return this.pending;
  }

  async cancelSubscription(subscriptionId: string) {
    return (await this.billing()).cancelSubscription(subscriptionId);
  }
  async readPayments(customerId: string) {
    return (await this.billing()).readPayments(customerId);
  }
  async refundPayment(paymentId: string) {
    return (await this.billing()).refundPayment(paymentId);
  }
  async startCheckout(
    input: Parameters<SubscriptionBilling['startCheckout']>[0]
  ) {
    return (await this.billing()).startCheckout(input);
  }
  async closeCheckouts(customerId: string) {
    return (await this.billing()).closeCheckouts(customerId);
  }
  async readLiveSubscription(customerId: string) {
    return (await this.billing()).readLiveSubscription(customerId);
  }
  async openPortal(input: Parameters<SubscriptionBilling['openPortal']>[0]) {
    return (await this.billing()).openPortal(input);
  }
  async readCallback(
    input: Parameters<SubscriptionBilling['readCallback']>[0]
  ) {
    return (await this.billing()).readCallback(input);
  }
  async readSubscription(subscriptionId: string) {
    return (await this.billing()).readSubscription(subscriptionId);
  }
  async listSubscriptions(
    request: Parameters<SubscriptionBilling['listSubscriptions']>[0]
  ) {
    return (await this.billing()).listSubscriptions(request);
  }
  async readPaidCheckout(sessionId: string) {
    return (await this.billing()).readPaidCheckout(sessionId);
  }
}

export const STRIPE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule = {
  provider: STRIPE_PROVIDER,
  secrets: billingStripeSecretDefs,

  async create(env) {
    const secretKey = await env.readSecret(StripeSecretKeys.secretKey);
    if (secretKey === null) return null;
    const webhookSecret = await env.readSecret(StripeSecretKeys.webhookSecret);
    const transport = await transportOf(env);
    return new LazyStripeSubscriptionBilling(async () => {
      const { createStripeSubscriptionBilling } = await import(
        './stripe-subscription'
      );
      return createStripeSubscriptionBilling({
        secretKey,
        webhookSecret,
        offer: env.offer,
        now: env.now,
        transport,
      });
    });
  },

  async reconcile(env) {
    const secretKey = await env.readSecret(StripeSecretKeys.secretKey);
    if (secretKey === null) return null;
    const [{ reconcileStripeOffer }, { createStripeClient }] =
      await Promise.all([
        import('@pkgs/billing-stripe-shared-ts/offer-reconcile'),
        import('./stripe-subscription'),
      ]);
    const result = await reconcileStripeOffer(
      createStripeClient(secretKey, await transportOf(env)),
      env.offer,
      { callbackUrl: env.callbackUrl },
      env.log
    );
    if (result.newWebhookSecret !== null) {
      env.log.warn(
        `stripe: created webhook endpoint ${result.webhookEndpointId}; store its secret as ${StripeSecretKeys.webhookSecret}`
      );
    }
    return {
      products: result.products.length,
      prices: result.prices.length,
      portalConfigurationId: result.portalConfigurationId,
      webhookEndpointId: result.webhookEndpointId,
    };
  },
};
