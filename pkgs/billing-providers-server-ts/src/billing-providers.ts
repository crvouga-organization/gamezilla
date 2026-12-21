import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { PADDLE_MEMBERSHIP_PROVIDER } from '@pkgs/billing-paddle-shared-ts/provider-module';
import type {
  MembershipProviderEnv,
  MembershipProviderModule,
} from '@pkgs/billing-root-shared-ts/provider-module';
import type { MembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import { createMembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import {
  APPLE_MEMBERSHIP_PROVIDER,
  GOOGLE_MEMBERSHIP_PROVIDER,
} from '@pkgs/billing-store-server-ts/provider-modules';
import { STRIPE_MEMBERSHIP_PROVIDER } from '@pkgs/billing-stripe-server-ts/provider-module';
import type { SecretStore } from '@pkgs/secret-store-shared-ts/interface';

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
