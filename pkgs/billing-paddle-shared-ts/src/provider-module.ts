import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@pkgs/billing-root-shared-ts/provider-module';

import { PaddleApi, paddleOriginForApiKey } from './paddle-api';
import {
  PADDLE_PROVIDER,
  PaddleSubscriptionBilling,
} from './paddle-subscription';
import { billingPaddleSecretDefs } from './secret-defs';
import { PaddleSecretKeys } from './secret-keys';

async function apiKeyOf(env: SubscriptionProviderEnv): Promise<string | null> {
  return await env.readSecret(PaddleSecretKeys.apiKey);
}

export const PADDLE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule = {
  provider: PADDLE_PROVIDER,
  secrets: billingPaddleSecretDefs,

  async create(env) {
    const apiKey = await apiKeyOf(env);
    if (apiKey === null) return null;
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
    const { reconcilePaddleOffer } = await import('./offer-reconcile');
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
