import { assert } from '@platform/assert-shared/singleton';
import { PADDLE_MEMBERSHIP_PROVIDER } from '@platform/payments-paddle-shared/provider-module';
import type {
  MembershipProviderEnv,
  MembershipProviderModule,
} from '@platform/payments-shared/provider-module';
import type { MembershipProviders } from '@platform/payments-shared/providers';
import { createMembershipProviders } from '@platform/payments-shared/providers';
import {
  APPLE_MEMBERSHIP_PROVIDER,
  GOOGLE_MEMBERSHIP_PROVIDER,
} from '@platform/payments-app-stores-server/provider-modules';
import { STRIPE_MEMBERSHIP_PROVIDER } from '@platform/payments-stripe-server/provider-module';
import type { SecretStore } from '@platform/secret-store-shared/interface';

export const MEMBERSHIP_PROVIDER_MODULES: readonly MembershipProviderModule[] =
  [
    STRIPE_MEMBERSHIP_PROVIDER,
    PADDLE_MEMBERSHIP_PROVIDER,
    APPLE_MEMBERSHIP_PROVIDER,
    GOOGLE_MEMBERSHIP_PROVIDER,
  ];

export function membershipSecretReader(
  secretStore: SecretStore
): MembershipProviderEnv['readSecret'] {
  return async (name) => {
    const raw = (await secretStore.getOptional(name))?.readSecretValue();
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  };
}

export type MembershipProviderInitLogger = {
  readonly error: (
    message: string,
    meta?: Readonly<Record<string, unknown>>
  ) => void;
};

export class MembershipProviderConfigError extends Error {
  constructor(provider: string, cause: unknown) {
    assert.nonEmptyString(
      provider,
      'MembershipProviderConfigError: provider must be a non-empty string'
    );
    super(
      `billing provider ${provider}: ${cause instanceof Error ? cause.message : String(cause)}`
    );
    this.name = 'MembershipProviderConfigError';
  }
}

function logProviderInitError(
  log: MembershipProviderInitLogger | undefined,
  provider: string,
  error: MembershipProviderConfigError
): void {
  const message = `Skipping billing provider ${provider} due to configuration error: ${error.message}`;
  if (log !== undefined) {
    log.error(message, { provider, error: error.message });
    return;
  }
  console.error(message);
}

async function buildProviderModule(
  module: MembershipProviderModule,
  env: MembershipProviderEnv,
  log: MembershipProviderInitLogger | undefined,
  failures: Map<string, MembershipProviderConfigError>
) {
  try {
    return await module.create(env);
  } catch (error) {
    const configError = new MembershipProviderConfigError(
      module.provider,
      error
    );
    failures.set(module.provider, configError);
    logProviderInitError(log, module.provider, configError);
    return null;
  }
}

export async function createConfiguredMembershipProviders(args: {
  readonly env: MembershipProviderEnv;
  readonly chooseCheckout: (configured: readonly string[]) => string | null;
  readonly modules?: readonly MembershipProviderModule[];
  readonly log?: MembershipProviderInitLogger;
}): Promise<MembershipProviders | null> {
  const modules = args.modules ?? MEMBERSHIP_PROVIDER_MODULES;
  const failures = new Map<string, MembershipProviderConfigError>();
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
  return createMembershipProviders({ all: configured, checkout });
}
