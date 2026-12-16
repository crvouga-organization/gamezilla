import { expect } from 'bun:test';
import { parseClientConfigRows } from '@libs/app-config-shared-ts/parse-client-config';
import { isProductionEnv } from '@libs/infra-shared-ts/env-file';
import { SECRETS } from '@libs/secrets-server-ts/registry';
import { validateSecretOrError } from '@libs/secrets-shared-ts/secret';
import { PaddleSecretKeys } from '@pkgs/billing-paddle-shared-ts/secret-keys';
import { StripeSecretKeys } from '@pkgs/billing-stripe-shared-ts/secret-keys';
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
  'at least one Plus payment provider accepts the production account settings',
  async (w) => {
    const secrets = await liveSecrets(w);
    const verdicts: string[] = [];
    for (const secret of SECRETS.filter((s) => PAYMENT_KEYS.includes(s.name))) {
      const value = secrets.get(secret.name)?.trim() ?? '';
      if (value.length === 0) {
        verdicts.push(`${secret.name}: not set`);
        continue;
      }
      const error = await validateSecretOrError(secret, {
        env: w.env,
        secretValue: value,
        secrets,
      });
      verdicts.push(`${secret.name}: ${error === null ? 'ok' : String(error)}`);
    }
    expect(
      verdicts.some((verdict) => verdict.endsWith(': ok')),
      `no payment vendor accepts this environment: ${verdicts.join('; ')}`
    ).toBe(true);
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
  await response.body?.cancel();
  expect(response.status).toBe(404);
  if (isProductionEnv(w.env)) {
    await awaitApiAnswered(w);
    const config = parseClientConfigRows(await liveRows());
    expect(
      config.billing_enabled,
      'billing must be enabled in production'
    ).toBe(true);
  }
});
