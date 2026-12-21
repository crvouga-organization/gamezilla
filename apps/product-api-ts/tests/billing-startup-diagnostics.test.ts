import { describe, expect, test } from 'bun:test';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import { createMembershipBilling } from '../src/product-server';

function captureLogger(): {
  readonly log: Logger;
  readonly errors: Array<{
    readonly message: string;
    readonly context: Record<string, unknown> | undefined;
  }>;
} {
  const errors: Array<{
    readonly message: string;
    readonly context: Record<string, unknown> | undefined;
  }> = [];
  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (message, context) => {
      errors.push({ message, context });
    },
    child: () => log,
  };
  return { log, errors };
}

describe('createMembershipBilling startup diagnostics', () => {
  test('logs kind, message, and configuredProvider on ConfigurationError without secrets', async () => {
    const { log, errors } = captureLogger();
    const billing = await createMembershipBilling({
      env: { BILLING_PROVIDER: 'stripe' },
      secretStore: createApiSecretStore({}, () => 0),
      now: () => 0,
      fetch: () =>
        new Promise((resolve) => {
          resolve(new Response(null, { status: 200 }));
        }),
      log,
    });
    expect(billing).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.context).toEqual({
      kind: 'ConfigurationError',
      message:
        'BILLING_PROVIDER=stripe, but stripe is not configured (configured: none)',
      configuredProvider: 'stripe',
    });
  });

  test('logs kind, message, and configuredProvider on MembershipProviderConfigError without leaking secret values', async () => {
    const { log, errors } = captureLogger();
    const secretValue = 'apple_private_key_super_secret_do_not_log';
    const billing = await createMembershipBilling({
      env: {
        APPLE_IAP_PRIVATE_KEY: secretValue,
      },
      secretStore: createApiSecretStore(
        { APPLE_IAP_PRIVATE_KEY: secretValue },
        () => 0
      ),
      now: () => 0,
      fetch: () =>
        new Promise((resolve) => {
          resolve(new Response(null, { status: 200 }));
        }),
      log,
    });
    expect(billing).toBeNull();
    const diagnostic = errors.find(
      (entry) =>
        entry.message ===
        'Invalid billing configuration. Purchases are disabled.'
    );
    expect(diagnostic?.context?.['kind']).toBe('MembershipProviderConfigError');
    expect(diagnostic?.context?.['configuredProvider']).toBeNull();
    expect(typeof diagnostic?.context?.['message']).toBe('string');
    expect(JSON.stringify(errors)).not.toContain(secretValue);
  });
});
