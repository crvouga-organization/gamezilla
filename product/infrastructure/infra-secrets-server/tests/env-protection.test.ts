import { describe, expect, test } from 'bun:test';
import { ObservabilitySecretName } from '@product/infra-observability-shared/secret-names';
import { SECRETS } from '@product/infra-secrets-server/registry';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import { REPO_SECRETS_ENVS } from '@product/infra-secrets-shared/secrets-envs';
import { SHARED_SECRETS_ENV } from '@product/infra-secrets-shared/shared-secrets';
import {
  ENV_FILES,
  LOCAL_SECRETS_ENV,
  PRODUCTION_ENV_NAMES,
  SECRETS_ENVS,
  type SecretsEnv,
} from '@product/infra-shared/envs';

function synthetic(
  name: string,
  protection: SecretsEnv['protection']
): SecretsEnv {
  return {
    env: name,
    githubEnvironment: name,
    protection,
    oauthCallbackOrigin: `https://api.${name}.example.test`,
  };
}

describe('secrets and environment protection', () => {
  test('every provisioned env and the local one are secrets envs, plus the shared one; production ones and shared are never cached', () => {
    expect([...REPO_SECRETS_ENVS.all].sort()).toEqual(
      [...Object.keys(SECRETS_ENVS), SHARED_SECRETS_ENV].sort()
    );
    expect(REPO_SECRETS_ENVS.production).toEqual([
      ...PRODUCTION_ENV_NAMES,
      SHARED_SECRETS_ENV,
    ]);
  });

  test('the local secrets env is the only one with no provisioned environment, and it is never production', () => {
    expect(Object.keys(SECRETS_ENVS).sort()).toEqual(
      [...Object.keys(ENV_FILES), LOCAL_SECRETS_ENV].sort()
    );
    expect(SECRETS_ENVS[LOCAL_SECRETS_ENV]).toMatchObject({
      githubEnvironment: 'development',
      protection: 'standard',
    });
  });
});

describe('secret validators and environment protection', () => {
  test('the read-only database url is checked by shape and is not pinged', async () => {
    const readonly = SECRETS.find(
      (s) => s.name === ObservabilitySecretName.readonlyDatabaseUrl
    );
    expect(readonly?.optional).toBe(true);
    expect(readonly?.managedBy).toBe('tofu');
    if (readonly === undefined) return;
    const env = synthetic('live', 'production');
    expect(
      await validateSecretOrError(readonly, {
        env,
        secretValue: 'postgresql://obs_read:secret@db.example/neondb',
        secrets: new Map(),
      })
    ).toBeNull();
    expect(
      await validateSecretOrError(readonly, {
        env,
        secretValue: 'https://archive.example',
        secrets: new Map(),
      })
    ).toMatch(/postgres/);
  });
});
