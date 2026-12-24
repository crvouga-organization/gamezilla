import { expect } from 'bun:test';
import { parseClientConfigRows } from '@product/app-config-shared/parse-client-config';
import { isProductionEnv } from '@product/infra-shared/env-file';
import { envFile } from '@product/infra-shared/envs';
import { SECRETS } from '@product/infra-secrets-server/registry';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import { PaddleSecretKeys } from '@platform/payments-paddle-shared/secret-keys';
import { StripeSecretKeys } from '@platform/payments-stripe-shared/secret-keys';
import { checkRewardPlayer } from './check-reward-player';
import { awaitApiAnswered, liveRows } from './client-config.steps';
import { Then } from './define';
import { liveSecretOrEmpty, liveSecrets } from './live-secrets';

const LIVE_PREFIX: ReadonlyArray<readonly [string, string]> = [
  [StripeSecretKeys.secretKey, 'sk_live_'],
  [StripeSecretKeys.publishableKey, 'pk_live_'],
  [PaddleSecretKeys.apiKey, 'pdl_live_'],
];

const PAYMENT_KEYS = [StripeSecretKeys.secretKey, PaddleSecretKeys.apiKey];

Then(
  'the chosen Plus payment provider accepts the production account settings',
  async (w) => {
    const secrets = await liveSecrets(w);
    const provider = envFile(w.env.env).billing.provider;
    const names =
      provider === 'stripe'
        ? [StripeSecretKeys.secretKey, StripeSecretKeys.publishableKey]
        : [PaddleSecretKeys.apiKey, PaddleSecretKeys.webhookSecret];
    for (const name of names) {
      const secret = SECRETS.find((entry) => entry.name === name);
      if (!secret) throw new Error('Unknown billing setting ' + name);
      const value = secrets.get(name)?.trim();
      if (!value) throw new Error('Missing production billing setting ' + name);
      const error = await validateSecretOrError(secret, {
        env: w.env,
        secretValue: value,
        secrets,
      });
      if (error !== null)
        throw new Error('Production billing validation failed for ' + name);
    }
  }
);

Then(
  'payments in this environment are real exactly when it is a production environment',
  async (w) => {
    const live = isProductionEnv(w.env);
    const wrongMode: string[] = [];
    let providers = 0;
    for (const [name, prefix] of LIVE_PREFIX) {
      const value = await liveSecretOrEmpty(w, name);
      if (value.length > 0 && PAYMENT_KEYS.includes(name)) providers++;
      if (value.length > 0 && value.startsWith(prefix) !== live) {
        wrongMode.push(name);
      }
    }
    expect(
      providers,
      'No configured payment provider to verify'
    ).toBeGreaterThan(0);
    expect(
      wrongMode,
      `expected ${live ? 'live' : 'test/sandbox'} keys in ${w.env.env}`
    ).toEqual([]);
  }
);

Then('the app is ready to take payment notices', async (w) => {
  const response = await w.http.fetch(
    `${w.origins.api}/api/billing/callback/__health-probe__`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }
  );
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Unknown billing provider' });
  if (isProductionEnv(w.env)) {
    await awaitApiAnswered(w);
    const config = parseClientConfigRows(await liveRows());
    expect(
      config.billing_enabled,
      'billing must be enabled in production'
    ).toBe(true);
  }
});

Then(
  'the app is ready for ad rewards and refuses unsigned mobile rewards and requests without an account',
  async (w) => {
    const base = w.origins.api + '/api/rewards';
    const ready = await w.http.fetch(base + '/ready');
    expect(ready.status).toBe(200);
    const config: unknown = await ready.json();
    expect(config).toEqual({ ready: true });
    const unsigned = await w.http.fetch(base + '/callback');
    expect(unsigned.status).toBe(403);
    const guest = await w.http.fetch(base + '/start', {
      method: 'POST',
      body: '{}',
    });
    expect(guest.status).toBe(403);
    const claim = await w.http.fetch(base + '/web', {
      method: 'POST',
      body: 'health-probe',
    });
    expect(claim.status).toBe(403);
  }
);

Then(
  'the public site lists the approved web and mobile ad sellers',
  async (w) => {
    await checkRewardPlayer(w.http, w.origins, [
      await liveSecretOrEmpty(w, 'ADSENSE_CLIENT_ID'),
      await liveSecretOrEmpty(w, 'ADMOB_ANDROID_UNIT'),
      await liveSecretOrEmpty(w, 'ADMOB_IOS_UNIT'),
    ]);
  }
);
