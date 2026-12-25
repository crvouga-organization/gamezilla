// @io-wall-ok environment

import { assert } from '@platform/assert-shared/singleton';
import { FEEDBACK_GITHUB_TOKEN } from '@product/infra-secrets-shared/infra-secrets';
import { activeSecretsEnv } from '@product/infra-secrets-shared/secret';
import type { EnvFile } from '@product/infra-shared/env-file';
import { apiWorkerVars, isProductionEnv } from '@product/infra-shared/env-file';
import { envFile, secretsEnv } from '@product/infra-shared/envs';
import { getApiWorkerSecrets } from './registry';
import { refreshSecretsIntoEnv } from './secrets';

const WORKER_EXTRA_ENV_KEYS = ['OBSERVABILITY_ENABLED'] as const;

export async function workerSecrets(): Promise<Record<string, string>> {
  await refreshSecretsIntoEnv();
  return releaseWorkerSecrets(envFile(activeSecretsEnv().env), process.env);
}

export async function releaseWorkerSecrets(
  env: EnvFile,
  values: Readonly<Record<string, string | undefined>>
): Promise<Record<string, string>> {
  const payload = workerSecretPayload(env, values);
  if (isProductionEnv(env)) {
    await FEEDBACK_GITHUB_TOKEN.validate({
      env: secretsEnv(env.env),
      secretValue: payload[FEEDBACK_GITHUB_TOKEN.name] ?? '',
      secrets: new Map([
        [
          'GITHUB_ADMIN_TOKEN',
          values['GITHUB_ADMIN_TOKEN']?.trim() ||
            values['GH_ADMIN_TOKEN'] ||
            '',
        ],
      ]),
    });
  }
  return payload;
}

export function workerSecretPayload(
  env: EnvFile,
  values: Readonly<Record<string, string | undefined>>
): Record<string, string> {
  const scope = env.env;
  const vars = apiWorkerVars(env);
  const payload: Record<string, string> = { SECRETS_ENV: scope };
  for (const entry of getApiWorkerSecrets()) {
    if (entry.name in vars) continue;
    const value = (values[entry.name] ?? '').trim();
    if (value.length === 0) {
      if (entry.optional) continue;
      assert.fail(
        `Worker deploy: missing secret ${entry.name} (add to secrets env \`${scope}\`)`
      );
    }
    payload[entry.name] = value;
  }
  for (const key of WORKER_EXTRA_ENV_KEYS) {
    const value = (values[key] ?? '').trim();
    if (value.length > 0) payload[key] = value;
  }
  return payload;
}

export function hyperdriveId(): string {
  const id = (process.env['HYPERDRIVE_ID'] ?? '').trim();
  assert.nonEmptyString(
    id,
    `Worker deploy: missing HYPERDRIVE_ID in secrets env \`${activeSecretsEnv().env}\` (run @product/infra-server#apply:foundation)`
  );
  return id;
}
