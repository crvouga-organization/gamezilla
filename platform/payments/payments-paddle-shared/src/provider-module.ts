import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@platform/payments-shared/provider-module';

import { billingPaddleSecretDefs } from './secret-defs';
import { PaddleSecretKeys } from './secret-keys';
import { PADDLE_PROVIDER } from './wire';

async function apiKeyOf(env: SubscriptionProviderEnv): Promise<string | null> {
  return await env.readSecret(PaddleSecretKeys.apiKey);
}

export const PADDLE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule = {
  provider: PADDLE_PROVIDER,
  secrets: billingPaddleSecretDefs,

  async create(env) {
    const apiKey = await apiKeyOf(env);
    if (apiKey === null) return null;
    const { PaddleSubscriptionBilling } = await import('./paddle-subscription');
    return new PaddleSubscriptionBilling({
      apiKey,
      webhookSecret: await env.readSecret(PaddleSecretKeys.webhookSecret),
      checkoutUrl: await env.readSecret(PaddleSecretKeys.checkoutUrl),
      offer: env.offer,
      now: env.now,
      fetch: env.fetch,
    });
  },

  async reconcile(env) {
    const apiKey = await apiKeyOf(env);
    if (apiKey === null) return null;
    const [{ PaddleApi, paddleOriginForApiKey }, { reconcilePaddleOffer }] =
      await Promise.all([import('./paddle-api'), import('./offer-reconcile')]);
    const result = await reconcilePaddleOffer(
      new PaddleApi({
        apiKey,
        origin: paddleOriginForApiKey(apiKey),
        fetch: env.fetch,
      }),
      env.offer,
      { callbackUrl: env.callbackUrl },
      env.log
    );
    if (result.newWebhookSecret !== null) {
      env.log.warn(
        `paddle: created notification destination ${result.notificationSettingId}; store its secret key as ${PaddleSecretKeys.webhookSecret}`
      );
    }
    return {
      productId: result.productId,
      prices: result.prices.length,
      notificationSettingId: result.notificationSettingId,
      unpricedCurrencies: result.unpricedCurrencies,
    };
  },
};
