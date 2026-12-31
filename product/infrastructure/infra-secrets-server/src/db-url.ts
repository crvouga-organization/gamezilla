import { wallTimers } from '@platform/clock-shared/wall-timers';
import { assertNonProdDatabaseUrlForTooling } from '@platform/database-url-policy-server/database-url-policy-tooling';
import { pingPostgres } from '@platform/sql-client-postgres-server/ping';
import type { SecretInput } from '@product/infra-secrets-shared/secret';
import { Secret } from '@product/infra-secrets-shared/secret';
import { isProductionEnv } from '@product/infra-shared/env-file';

const POSTGRES_URL_PREFIX = /^(postgres|postgresql):\/\//i;

async function validateDatabaseUrl(input: SecretInput): Promise<void> {
  const v = input.secretValue.trim();
  if (v.length === 0) throw new Error('Must be non-empty');
  if (!POSTGRES_URL_PREFIX.test(v) && !v.startsWith('http://')) {
    throw new Error('Must start with postgres://, postgresql://, or http://');
  }
  if (!URL.canParse(v)) {
    throw new Error('Must be a valid URL');
  }

  if (!isProductionEnv(input.env) && POSTGRES_URL_PREFIX.test(v)) {
    await assertNonProdDatabaseUrlForTooling(v, {
      surface: 'secret.validate',
      secretsEnv: input.env.env,
    });
  }

  if (POSTGRES_URL_PREFIX.test(v)) {
    try {
      await pingPostgres(v, wallTimers);
    } catch (e) {
      throw new Error(
        `Postgres unreachable: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }
}

export async function validateReadonlyDatabaseUrl(
  input: SecretInput
): Promise<void> {
  const value = input.secretValue.trim();
  if (value.length === 0) throw new Error('Must be non-empty');
  if (!POSTGRES_URL_PREFIX.test(value)) {
    throw new Error('Must start with postgres:// or postgresql://');
  }
  if (!URL.canParse(value)) {
    throw new Error('Must be a valid URL');
  }
  if (!isProductionEnv(input.env)) {
    await assertNonProdDatabaseUrlForTooling(value, {
      surface: 'secret.validate',
      secretsEnv: input.env.env,
    });
  }
}

export const DATABASE_URL = new Secret({
  name: 'DATABASE_URL',
  hint: "Postgres connection URL — derived by OpenTofu from this environment's PlanetScale Postgres delivery role (product/infrastructure/infra-shared/tofu/modules/database).",
  pushToApiWorker: false,
  managedBy: 'tofu',
  validate: validateDatabaseUrl,
});
