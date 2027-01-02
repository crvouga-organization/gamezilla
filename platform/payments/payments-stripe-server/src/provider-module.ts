import { assert } from '@platform/assert-shared/singleton';
import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
  SubscriptionProviderSecretDef,
} from '@platform/payments-shared/provider-module';
import { isSubscriptionProviderId } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { billingStripeSecretDefs } from '@platform/payments-stripe-shared/secret-defs';
import {
  StripeBindingKeys,
  StripeSecretKeys,
} from '@platform/payments-stripe-shared/secret-keys';
import type { StripeSubscriptionTransport } from './stripe-subscription';

const STRIPE_PROVIDER = 'stripe';

export type StripeProviderKeyBindings = {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly apiOrigin?: string;
};

export type StripeProviderModuleOptions = {
  readonly provider: string;
  readonly mode?: 'live' | 'test';
  readonly keys: StripeProviderKeyBindings;
  readonly secrets?: readonly SubscriptionProviderSecretDef[];
  readonly transport?: (
    env: Pick<SubscriptionProviderEnv, 'readSecret' | 'fetch'>
  ) => Promise<StripeSubscriptionTransport>;
};

async function transportOf(
  env: Pick<SubscriptionProviderEnv, 'readSecret' | 'fetch'>,
  apiOriginKey: string | undefined
): Promise<StripeSubscriptionTransport> {
  const origin =
    apiOriginKey === undefined ? null : await env.readSecret(apiOriginKey);
  return origin === null ? { fetch: env.fetch } : { origin, fetch: env.fetch };
}

class LazyStripeSubscriptionBilling implements SubscriptionBilling {
  private pending: Promise<SubscriptionBilling> | undefined;

  constructor(
    readonly provider: string,
    private readonly load: () => Promise<SubscriptionBilling>
  ) {
    assert.ok(
      isSubscriptionProviderId(provider),
      `lazy Stripe billing provider '${provider}' must be a lowercase slug`
    );
  }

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

export function createLazyStripeSubscriptionBilling(
  provider: string,
  load: () => Promise<SubscriptionBilling>
): SubscriptionBilling {
  return new LazyStripeSubscriptionBilling(provider, load);
}

async function reconcileStripeProvider(
  options: StripeProviderModuleOptions,
  resolveTransport: (
    env: Pick<SubscriptionProviderEnv, 'readSecret' | 'fetch'>
  ) => Promise<StripeSubscriptionTransport>,
  env: Parameters<NonNullable<SubscriptionProviderModule['reconcile']>>[0]
) {
  const secretKey = await env.readSecret(options.keys.secretKey);
  if (secretKey === null) return null;
  const [{ reconcileStripeOffer }, { createStripeClient }] = await Promise.all([
    import('@platform/payments-stripe-shared/offer-reconcile'),
    import('./stripe-subscription'),
  ]);
  const result = await reconcileStripeOffer(
    createStripeClient(secretKey, await resolveTransport(env)),
    env.offer,
    { callbackUrl: env.callbackUrl },
    env.log
  );
  if (result.newWebhookSecret !== null) {
    env.log.warn(
      `${options.provider}: created webhook endpoint ${result.webhookEndpointId}; store its secret as ${options.keys.webhookSecret}`
    );
  }
  return {
    products: result.products.length,
    prices: result.prices.length,
    portalConfigurationId: result.portalConfigurationId,
    webhookEndpointId: result.webhookEndpointId,
  };
}

export function createStripeProviderModule(
  options: StripeProviderModuleOptions
): SubscriptionProviderModule {
  assert.ok(
    isSubscriptionProviderId(options.provider),
    `stripe provider module id '${options.provider}' must be a lowercase slug`
  );
  const resolveTransport =
    options.transport ??
    ((env: Pick<SubscriptionProviderEnv, 'readSecret' | 'fetch'>) =>
      transportOf(env, options.keys.apiOrigin));
  return {
    provider: options.provider,
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    secrets: options.secrets ?? [],

    async create(env) {
      const secretKey = await env.readSecret(options.keys.secretKey);
      if (secretKey === null) return null;
      const webhookSecret = await env.readSecret(options.keys.webhookSecret);
      const transport = await resolveTransport(env);
      return createLazyStripeSubscriptionBilling(options.provider, async () => {
        const { createStripeSubscriptionBilling } = await import(
          './stripe-subscription'
        );
        return createStripeSubscriptionBilling({
          provider: options.provider,
          secretKey,
          webhookSecret,
          offer: env.offer,
          now: env.now,
          transport,
        });
      });
    },

    reconcile: (env) => reconcileStripeProvider(options, resolveTransport, env),
  };
}

export const STRIPE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule =
  createStripeProviderModule({
    provider: STRIPE_PROVIDER,
    mode: 'live',
    keys: {
      secretKey: StripeSecretKeys.secretKey,
      webhookSecret: StripeSecretKeys.webhookSecret,
      apiOrigin: StripeBindingKeys.apiOrigin,
    },
    secrets: billingStripeSecretDefs,
  });
