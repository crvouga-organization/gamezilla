import { expect } from 'bun:test';
import { SECRETS } from '@product/infra-secrets-server/registry';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import { Then } from './define';
import { liveSecrets } from './live-secrets';

function valueOf(secrets: ReadonlyMap<string, string>, name: string): string {
  return secrets.get(name)?.trim() ?? '';
}

Then('every required service setting is present and has a value', async (w) => {
  const secrets = await liveSecrets(w);
  expect(SECRETS.some((s) => !s.optional)).toBe(true);
  const missing = SECRETS.filter(
    (secret) => !secret.optional && valueOf(secrets, secret.name).length === 0
  ).map((secret) => secret.name);
  expect(missing, `missing in ${w.env.env}`).toEqual([]);
});

Then(
  'the checks for each configured service still accept its settings',
  async (w) => {
    const secrets = await liveSecrets(w);
    const invalid: string[] = [];
    let checked = 0;
    for (const secret of SECRETS) {
      const value = valueOf(secrets, secret.name);
      if (value.length === 0) continue;
      checked++;
      const error = await validateSecretOrError(secret, {
        env: w.env,
        secretValue: value,
        secrets,
      });
      if (error !== null) invalid.push(`${secret.name}: ${String(error)}`);
    }
    expect(checked).toBeGreaterThan(0);
    expect(invalid).toEqual([]);
  }
);
