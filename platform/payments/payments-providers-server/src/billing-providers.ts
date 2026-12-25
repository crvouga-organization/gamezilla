import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { PADDLE_SUBSCRIPTION_PROVIDER } from '@pkgs/billing-paddle-shared-ts/provider-module';
import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@pkgs/billing-root-shared-ts/provider-module';
import type { SubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import { createSubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import {
  APPLE_SUBSCRIPTION_PROVIDER,
  GOOGLE_SUBSCRIPTION_PROVIDER,
} from '@pkgs/billing-store-server-ts/provider-modules';
import { STRIPE_SUBSCRIPTION_PROVIDER } from '@pkgs/billing-stripe-server-ts/provider-module';
import type { SecretStore } from '@pkgs/secret-store-shared-ts/interface';

export const SUBSCRIPTION_PROVIDER_MODULES: readonly SubscriptionProviderModule[] =
  [
    STRIPE_SUBSCRIPTION_PROVIDER,
    PADDLE_SUBSCRIPTION_PROVIDER,
    APPLE_SUBSCRIPTION_PROVIDER,
    GOOGLE_SUBSCRIPTION_PROVIDER,
  ];

export function subscriptionSecretReader(
  secretStore: SecretStore
): SubscriptionProviderEnv['readSecret'] {
  return async (name) => {
    const raw = (await secretStore.getOptional(name))?.readSecretValue();
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  };
}

export type SubscriptionProviderInitLogger = {
  readonly error: (
    message: string,
    meta?: Readonly<Record<string, unknown>>
  ) => void;
};

export class SubscriptionProviderConfigError extends Error {
  constructor(provider: string, cause: unknown) {
    assert.nonEmptyString(
      provider,
      'SubscriptionProviderConfigError: provider must be a non-empty string'
    );
    super(
      `billing provider ${provider}: ${cause instanceof Error ? cause.message : String(cause)}`
    );
    this.name = 'SubscriptionProviderConfigError';
  }
}

function logProviderInitError(
  log: SubscriptionProviderInitLogger | undefined,
  provider: string,
  error: SubscriptionProviderConfigError
): void {
  const message = `Skipping billing provider ${provider} due to configuration error: ${error.message}`;
  if (log !== undefined) {
    log.error(message, { provider, error: error.message });
    return;
  }
  console.error(message);
}

async function buildProviderModule(
  module: SubscriptionProviderModule,
  env: SubscriptionProviderEnv,
  log: SubscriptionProviderInitLogger | undefined,
  failures: Map<string, SubscriptionProviderConfigError>
) {
  try {
    return await module.create(env);
  } catch (error) {
    const configError = new SubscriptionProviderConfigError(
      module.provider,
      error
    );
    failures.set(module.provider, configError);
    logProviderInitError(log, module.provider, configError);
    return null;
  }
}

export async function createConfiguredSubscriptionProviders(args: {
  readonly env: SubscriptionProviderEnv;
  readonly chooseCheckout: (configured: readonly string[]) => string | null;
  readonly modules?: readonly SubscriptionProviderModule[];
  readonly log?: SubscriptionProviderInitLogger;
}): Promise<SubscriptionProviders | null> {
  const modules = args.modules ?? SUBSCRIPTION_PROVIDER_MODULES;
  const failures = new Map<string, SubscriptionProviderConfigError>();
  const built = await Promise.all(
    modules.map((module) =>
      buildProviderModule(module, args.env, args.log, failures)
    )
  );
  const configured = built.filter((billing) => billing !== null);
  const checkout = args.chooseCheckout(configured.map((b) => b.provider));
  if (checkout === null) {
    if (configured.length === 0 && failures.size > 0) {
      const [firstFailure] = failures.values();
      if (firstFailure !== undefined) throw firstFailure;
    }
    return null;
  }
  const checkoutFailure = failures.get(checkout);
  if (checkoutFailure !== undefined) throw checkoutFailure;
  return createSubscriptionProviders({ all: configured, checkout });
}
