import type { Logger } from '@platform/logger-shared/logger';
import type { SubscriptionProviderModule } from '@platform/payments-shared/provider-module';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  ConfigurationError,
  readBillingProviderBinding,
  readBillingTestProviderBinding,
  readDeploymentProtection,
  resolveCheckoutProvider,
  resolveTestCheckoutProvider,
} from '@product/app-root-shared/env';
import type { createApiSecretStore } from '@product/app-root-shared/secret-store';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import type {
  EmbeddedStripeHandler,
  EmbeddedStripeRuntimeSlot,
} from './embedded-test-stripe-slot';
import type { toHonoExecutionContext } from './worker-execution-context';

export const EMBEDDED_TEST_STRIPE_PROVIDER = 'stripe-test';
export const EMBEDDED_TEST_STRIPE_PREFIX = '/api/billing/test-stripe/';

type DispatchableApp = {
  readonly fetch: (
    request: Request,
    env: ApiWorkerEnv,
    ctx: ReturnType<typeof toHonoExecutionContext>
  ) => Response | Promise<Response>;
};

type CreateBillingArgs = {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly now: () => number;
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
  readonly log: Logger;
  readonly extraModules?: readonly SubscriptionProviderModule[];
};

async function buildProviders(
  args: CreateBillingArgs
): Promise<SubscriptionProviders | null> {
  const [
    {
      createConfiguredSubscriptionProviders,
      SUBSCRIPTION_PROVIDER_MODULES,
      subscriptionSecretReader,
    },
    { SUBSCRIPTION_OFFER },
  ] = await Promise.all([
    import('@platform/payments-providers-server/billing-providers'),
    import('@product/billing-shared/subscription-offer'),
  ]);
  const modules =
    args.extraModules === undefined
      ? SUBSCRIPTION_PROVIDER_MODULES
      : [...SUBSCRIPTION_PROVIDER_MODULES, ...args.extraModules];
  return createConfiguredSubscriptionProviders({
    env: {
      readSecret: subscriptionSecretReader(args.secretStore),
      offer: SUBSCRIPTION_OFFER,
      now: args.now,
      fetch: args.fetch,
    },
    modules,
    chooseCheckout: (configured) =>
      resolveCheckoutProvider(readBillingProviderBinding(args.env), configured),
    chooseTestCheckout: (configured) =>
      resolveTestCheckoutProvider(
        readBillingTestProviderBinding(args.env),
        configured
      ),
    requireTestCheckoutForSynthetic:
      readDeploymentProtection(args.env) === 'production',
    log: args.log,
  });
}

export async function createSubscriptionBilling(
  args: CreateBillingArgs
): Promise<SubscriptionProviders | null> {
  try {
    return await buildProviders(args);
  } catch (error) {
    const { SubscriptionProviderConfigError } = await import(
      '@platform/payments-providers-server/billing-providers'
    );
    if (
      error instanceof SubscriptionProviderConfigError ||
      error instanceof ConfigurationError
    ) {
      args.log.error('Invalid billing configuration. Purchases are disabled.', {
        kind: error.name,
        message: error.message,
        configuredProvider: readBillingProviderBinding(args.env),
      });
      return null;
    }
    throw error;
  }
}

export async function openEmbeddedTestStripeSlot(args: {
  readonly env: ApiWorkerEnv;
  readonly apiOrigin: string | null;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly openSqlClient: ServerEnv['openSqlClient'];
  readonly now: () => number;
  readonly log: Logger;
  readonly getApp: () => DispatchableApp | null;
}): Promise<EmbeddedStripeRuntimeSlot | null> {
  if (args.apiOrigin === null) return null;
  const slotMod = await import('./embedded-test-stripe-slot');
  if (
    !(await slotMod.shouldEnableEmbeddedTestStripe({
      env: args.env,
      secretStore: args.secretStore,
      apiOrigin: args.apiOrigin,
    }))
  ) {
    return null;
  }
  return slotMod.createEmbeddedTestStripeSlot({
    env: args.env,
    apiOrigin: args.apiOrigin,
    secretStore: args.secretStore,
    openSqlClient: args.openSqlClient,
    now: args.now,
    log: args.log,
    getApp: args.getApp,
  });
}

export type { EmbeddedStripeHandler };
