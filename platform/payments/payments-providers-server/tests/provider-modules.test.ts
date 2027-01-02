import { describe, expect, test } from 'bun:test';
import {
  AppleSecretKeys,
  GoogleSecretKeys,
} from '@platform/payments-app-stores-server/provider-modules';
import { PaddleSecretKeys } from '@platform/payments-paddle-shared/secret-keys';
import {
  createConfiguredSubscriptionProviders,
  SUBSCRIPTION_PROVIDER_MODULES,
  SubscriptionProviderConfigError,
} from '@platform/payments-providers-server/billing-providers';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import type {
  SubscriptionProviderEnv,
  SubscriptionProviderModule,
} from '@platform/payments-shared/provider-module';
import { isSubscriptionProviderId } from '@platform/payments-shared/providers';
import { createStripeProviderModule } from '@platform/payments-stripe-server/provider-module';
import { StripeSecretKeys } from '@platform/payments-stripe-shared/secret-keys';

type ReconcileLog = Parameters<
  NonNullable<SubscriptionProviderModule['reconcile']>
>[0]['log'];

const noop = (): void => {};

const silentLog: ReconcileLog = {
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
  child: () => silentLog,
};

function env(
  secrets: Readonly<Record<string, string>>
): SubscriptionProviderEnv {
  return {
    readSecret: (name) => Promise.resolve(secrets[name] ?? null),
    offer: CONTRACT_OFFER,
    now: () => 0,
    fetch: () => Promise.reject(new Error('no network in this test')),
  };
}

const CONFIGURED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  stripe: { [StripeSecretKeys.secretKey]: 'sk_test_x' },
  paddle: { [PaddleSecretKeys.apiKey]: 'pdl_sdbx_apikey_x' },
  apple: {
    [AppleSecretKeys.keyId]: 'KEY1234567',
    [AppleSecretKeys.issuerId]: 'issuer-id',
    [AppleSecretKeys.privateKey]: 'fixture-key-unused-by-provider-construction',
    [AppleSecretKeys.bundleId]: 'app.exampleproduct.mobile',
  },
  google: {
    [GoogleSecretKeys.serviceAccountJson]: JSON.stringify({
      client_email: 'billing@test.iam.gserviceaccount.com',
      private_key: 'fixture-key-unused-by-provider-construction',
    }),
    [GoogleSecretKeys.packageName]: 'app.exampleproduct.mobile',
  },
};

function secretNames(): string[] {
  return SUBSCRIPTION_PROVIDER_MODULES.flatMap((m) =>
    m.secrets.map((s) => s.name)
  );
}

describe('the provider modules', () => {
  test('ids are unique slugs', () => {
    const ids = SUBSCRIPTION_PROVIDER_MODULES.map((m) => m.provider);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(isSubscriptionProviderId(id)).toBe(true);
  });

  test('secret names never collide, and every one is optional', () => {
    const names = secretNames();
    expect(new Set(names).size).toBe(names.length);
    for (const m of SUBSCRIPTION_PROVIDER_MODULES) {
      for (const secret of m.secrets) expect(secret.optional).toBe(true);
    }
  });

  for (const module of SUBSCRIPTION_PROVIDER_MODULES) {
    test(`${module.provider}: unconfigured builds nothing`, async () => {
      expect(await module.create(env({}))).toBeNull();
      if (module.reconcile !== undefined) {
        expect(
          await module.reconcile({
            ...env({}),
            callbackUrl: 'https://api.test/cb',
            log: silentLog,
          })
        ).toBeNull();
      }
    });

    test(`${module.provider}: configured builds an adapter answering to its id`, async () => {
      const secrets = CONFIGURED[module.provider];
      if (secrets === undefined) {
        throw new Error(`add ${module.provider} to CONFIGURED`);
      }
      const billing = await module.create(env(secrets));
      expect(billing?.provider).toBe(module.provider);
    });
  }
});

describe('createConfiguredSubscriptionProviders', () => {
  test('any configured subset, with any of it taking checkouts', async () => {
    const ids = Object.keys(CONFIGURED);
    for (let mask = 1; mask < 1 << ids.length; mask += 1) {
      const subset = ids.filter((_, i) => (mask & (1 << i)) !== 0);
      const secrets = subset.reduce<Record<string, string>>(
        (merged, id) => ({ ...merged, ...CONFIGURED[id] }),
        {}
      );
      for (const checkout of subset) {
        const providers = await createConfiguredSubscriptionProviders({
          env: env(secrets),
          chooseCheckout: () => checkout,
        });
        expect(providers?.checkout.provider).toBe(checkout);
        expect([...(providers?.byId.keys() ?? [])].sort()).toEqual(
          [...subset].sort()
        );
      }
    }
  });

  test('nothing configured is no billing', async () => {
    const providers = await createConfiguredSubscriptionProviders({
      env: env({}),
      chooseCheckout: (configured) => configured[0] ?? null,
    });
    expect(providers).toBeNull();
  });

  test('a module misconfigured names itself', async () => {
    const misconfigured = {
      provider: 'broken',
      secrets: [],
      create: () => Promise.reject(new Error('half its bindings are set')),
    };
    const result = createConfiguredSubscriptionProviders({
      env: env({}),
      chooseCheckout: () => null,
      modules: [...SUBSCRIPTION_PROVIDER_MODULES, misconfigured],
      log: silentLog,
    });
    await expect(result).rejects.toBeInstanceOf(
      SubscriptionProviderConfigError
    );
    await expect(result).rejects.toThrow('billing provider broken');
  });
});

describe('createConfiguredSubscriptionProviders error isolation', () => {
  test('a broken secondary provider logs an error and does not disable Stripe', async () => {
    const logged: Array<{
      readonly message: string;
      readonly meta: Readonly<Record<string, unknown>> | undefined;
    }> = [];
    const brokenApple: SubscriptionProviderModule = {
      provider: 'apple',
      secrets: [],
      create: () =>
        Promise.reject(new Error('missing APPLE_APP_STORE_PRIVATE_KEY')),
    };
    const providers = await createConfiguredSubscriptionProviders({
      env: env(CONFIGURED['stripe'] ?? {}),
      chooseCheckout: (configured) =>
        configured.includes('stripe') ? 'stripe' : null,
      modules: [
        ...SUBSCRIPTION_PROVIDER_MODULES.filter((m) => m.provider !== 'apple'),
        brokenApple,
      ],
      log: {
        error: (message, meta) => {
          logged.push({ message, meta });
        },
      },
    });
    expect(providers?.checkout.provider).toBe('stripe');
    expect([...(providers?.byId.keys() ?? [])]).toEqual(['stripe']);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.message).toContain('apple');
    expect(logged[0]?.message).toContain('APPLE_APP_STORE_PRIVATE_KEY');
  });

  test('still throws when the chosen checkout provider failed to initialize', async () => {
    const brokenStripe: SubscriptionProviderModule = {
      provider: 'stripe',
      secrets: [],
      create: () => Promise.reject(new Error('invalid stripe config')),
    };
    const result = createConfiguredSubscriptionProviders({
      env: env(CONFIGURED['paddle'] ?? {}),
      chooseCheckout: () => 'stripe',
      modules: [
        brokenStripe,
        ...SUBSCRIPTION_PROVIDER_MODULES.filter((m) => m.provider !== 'stripe'),
      ],
      log: silentLog,
    });
    await expect(result).rejects.toBeInstanceOf(
      SubscriptionProviderConfigError
    );
    await expect(result).rejects.toThrow('billing provider stripe');
  });
});

test('supports multiple Stripe provider instances with separate checkout and testCheckout roles', async () => {
  const stripeTestModule = createStripeProviderModule({
    provider: 'stripe-test',
    mode: 'test',
    keys: {
      secretKey: 'STRIPE_TEST_SECRET_KEY',
      webhookSecret: 'STRIPE_TEST_WEBHOOK_SECRET',
    },
  });
  const providers = await createConfiguredSubscriptionProviders({
    env: env({
      [StripeSecretKeys.secretKey]: 'sk_live_primary',
      STRIPE_TEST_SECRET_KEY: 'sk_test_sandbox',
    }),
    chooseCheckout: (configured) => {
      expect(configured).toEqual(['stripe']);
      return 'stripe';
    },
    chooseTestCheckout: (configured) => {
      expect(configured).toEqual(['stripe-test']);
      return 'stripe-test';
    },
    modules: [...SUBSCRIPTION_PROVIDER_MODULES, stripeTestModule],
  });
  expect(providers?.checkout.provider).toBe('stripe');
  expect(providers?.testCheckout?.provider).toBe('stripe-test');
  expect([...(providers?.byId.keys() ?? [])].sort()).toEqual([
    'stripe',
    'stripe-test',
  ]);
});
