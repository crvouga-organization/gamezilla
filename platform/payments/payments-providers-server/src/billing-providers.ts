import { assert } from '@platform/assert-shared/singleton';
import {
  APPLE_SUBSCRIPTION_PROVIDER,
  GOOGLE_SUBSCRIPTION_PROVIDER,
} from '@platform/payments-app-stores-server/provider-modules';
import { PADDLE_SUBSCRIPTION_PROVIDER } from '@platform/payments-paddle-shared/provider-module';
import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@platform/payments-shared/provider-module';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import { STRIPE_SUBSCRIPTION_PROVIDER } from '@platform/payments-stripe-server/provider-module';
import type { SecretStore } from '@platform/secret-store-shared/interface';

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

function rethrowFailureFor(
  failures: ReadonlyMap<string, SubscriptionProviderConfigError>,
  provider: string | undefined
): void {
  if (provider === undefined) return;
  const failure = failures.get(provider);
  if (failure !== undefined) throw failure;
}

function throwFirstFailure(
  failures: ReadonlyMap<string, SubscriptionProviderConfigError>
): void {
  const [firstFailure] = failures.values();
  if (firstFailure !== undefined) throw firstFailure;
}

export async function createConfiguredSubscriptionProviders(args: {
  readonly env: SubscriptionProviderEnv;
  readonly chooseCheckout: (configured: readonly string[]) => string | null;
  readonly chooseTestCheckout?: (
    configured: readonly string[]
  ) => string | null;
  readonly requireTestCheckoutForSynthetic?: boolean;
  readonly modules?: readonly SubscriptionProviderModule[];
  readonly log?: SubscriptionProviderInitLogger;
}): Promise<SubscriptionProviders | null> {
  const modules = args.modules ?? SUBSCRIPTION_PROVIDER_MODULES;
  const failures = new Map<string, SubscriptionProviderConfigError>();
  const built = await Promise.all(
    modules.map(async (module) => ({
      module,
      billing: await buildProviderModule(module, args.env, args.log, failures),
    }))
  );
  const configured = built.flatMap((entry) =>
    entry.billing === null
      ? []
      : [{ module: entry.module, billing: entry.billing }]
  );
  const liveIds = configured
    .filter((entry) => entry.module.mode !== 'test')
    .map((entry) => entry.billing.provider);
  const checkout = args.chooseCheckout(liveIds);
  if (checkout === null) {
    if (configured.length === 0) throwFirstFailure(failures);
    return null;
  }
  rethrowFailureFor(failures, checkout);
  const testIds = configured
    .filter((entry) => entry.module.mode === 'test')
    .map((entry) => entry.billing.provider);
  const testCheckout = args.chooseTestCheckout?.(testIds) ?? undefined;
  rethrowFailureFor(failures, testCheckout);
  return createSubscriptionProviders({
    all: configured.map((entry) => entry.billing),
    checkout,
    ...(testCheckout === undefined ? {} : { testCheckout }),
    ...(args.requireTestCheckoutForSynthetic === undefined
      ? {}
      : {
          requireTestCheckoutForSynthetic: args.requireTestCheckoutForSynthetic,
        }),
  });
}
