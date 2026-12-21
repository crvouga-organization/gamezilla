import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { MembershipBilling } from '@pkgs/billing-root-shared-ts/membership';
import type {
  MembershipProviderEnv,
  MembershipProviderModule,
} from '@pkgs/billing-root-shared-ts/provider-module';
import { billingStripeSecretDefs } from '@pkgs/billing-stripe-shared-ts/secret-defs';
import {
  StripeBindingKeys,
  StripeSecretKeys,
} from '@pkgs/billing-stripe-shared-ts/secret-keys';
import type { StripeMembershipTransport } from './stripe-membership';

const STRIPE_PROVIDER = 'stripe';

async function transportOf(
  env: Pick<MembershipProviderEnv, 'readSecret' | 'fetch'>
): Promise<StripeMembershipTransport> {
  const origin = await env.readSecret(StripeBindingKeys.apiOrigin);
  return origin === null ? { fetch: env.fetch } : { origin, fetch: env.fetch };
}

class LazyStripeMembershipBilling implements MembershipBilling {
  readonly provider = STRIPE_PROVIDER;
  private pending: Promise<MembershipBilling> | undefined;

  constructor(private readonly load: () => Promise<MembershipBilling>) {}

  private billing(): Promise<MembershipBilling> {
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

  async cancelMembership(subscriptionId: string) {
    return (await this.billing()).cancelMembership(subscriptionId);
  }
  async readPayments(customerId: string) {
    return (await this.billing()).readPayments(customerId);
  }
  async refundPayment(paymentId: string) {
    return (await this.billing()).refundPayment(paymentId);
  }
  async startCheckout(
    input: Parameters<MembershipBilling['startCheckout']>[0]
  ) {
    return (await this.billing()).startCheckout(input);
  }
  async closeCheckouts(customerId: string) {
    return (await this.billing()).closeCheckouts(customerId);
  }
  async readLiveMembership(customerId: string) {
    return (await this.billing()).readLiveMembership(customerId);
  }
  async openPortal(input: Parameters<MembershipBilling['openPortal']>[0]) {
    return (await this.billing()).openPortal(input);
  }
  async readCallback(input: Parameters<MembershipBilling['readCallback']>[0]) {
    return (await this.billing()).readCallback(input);
  }
  async readMembership(subscriptionId: string) {
    return (await this.billing()).readMembership(subscriptionId);
  }
  async listMemberships(
    request: Parameters<MembershipBilling['listMemberships']>[0]
  ) {
    return (await this.billing()).listMemberships(request);
  }
  async readPaidCheckout(sessionId: string) {
    return (await this.billing()).readPaidCheckout(sessionId);
  }
}

export const STRIPE_MEMBERSHIP_PROVIDER: MembershipProviderModule = {
  provider: STRIPE_PROVIDER,
  secrets: billingStripeSecretDefs,

  async create(env) {
    const secretKey = await env.readSecret(StripeSecretKeys.secretKey);
    if (secretKey === null) return null;
    const webhookSecret = await env.readSecret(StripeSecretKeys.webhookSecret);
    const transport = await transportOf(env);
    return new LazyStripeMembershipBilling(async () => {
      const { createStripeMembershipBilling } = await import(
        './stripe-membership'
      );
      return createStripeMembershipBilling({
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
        import('./stripe-membership'),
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
