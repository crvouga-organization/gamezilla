import { expect, test } from 'bun:test';
import { API_URL, VITE_API_URL } from '@product/infra-secrets-shared/api-url';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';

const env = secretsEnv(LOCAL_SECRETS_ENV);
const secrets = new Map<string, string>();
for (const variable of [API_URL, VITE_API_URL]) {
  test.each([
    'http://localhost:8080',
    'https://api.example.org/',
    'http://[::1]:4080',
  ])(`${variable.name} accepts an origin %s`, async (secretValue) => {
    expect(
      await validateSecretOrError(variable, { env, secrets, secretValue })
    ).toBeNull();
  });
  test.each([
    'ftp://example.org',
    'https://me:pw@example.org',
    'https://example.org/?debug=true',
    'https://example.org#preview',
    'https://example.org/v1',
    'https://example.org/?',
    'https://example.org/#',
    'https://example.org/foo/..',
  ])(`${variable.name} rejects %s`, async (secretValue) => {
    expect(
      await validateSecretOrError(variable, { env, secrets, secretValue })
    ).not.toBeNull();
  });
}
