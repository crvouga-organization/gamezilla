// @io-wall-ok environment

import type { Clock, Timers } from '@platform/clock-shared/types';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createScriptSecretStore } from '@platform/secret-store-shared/create-script-secret-store';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { connectPostgresProbe } from '@platform/sql-client-postgres-server/ping';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { assertNonProdDatabaseUrlForTooling } from '@product/infra-database-server/database-url-policy-tooling';
import { refreshSecretsIntoEnv } from '@product/infra-secrets-server/secrets';
import { isProductionEnv } from '@product/infra-shared/env-file';
import {
  ENV_FILES,
  LOCAL_SECRETS_ENV,
  PRODUCTION_ENV_NAMES,
  secretsEnv,
} from '@product/infra-shared/envs';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  type PublishDeploymentPolicyConfig,
  publishDeploymentPolicy,
} from '@product/permissions-server/publish-deployment-policy';

export type PublishPolicySession = {
  readonly sqlClient: SqlClient;
  readonly close: () => Promise<void>;
};

export type PublishPolicyDeps = {
  readonly openSession: () => PublishPolicySession;
  readonly clock: Clock;
  readonly timers: Pick<Timers, 'setTimeout'>;
  readonly config: PublishDeploymentPolicyConfig;
};

async function closeAfterFailure(
  session: PublishPolicySession,
  error: unknown
): Promise<never> {
  try {
    await session.close();
  } catch (closeError: unknown) {
    throw new AggregateError(
      [error, closeError],
      'publish-permission-policy failed and closing its pool also failed'
    );
  }
  throw error;
}

export async function runPublishPolicy(deps: PublishPolicyDeps): Promise<void> {
  await connectPostgresProbe(async () => {
    const session = deps.openSession();
    try {
      await publishDeploymentPolicy(
        session.sqlClient,
        deps.clock,
        null,
        deps.config
      );
    } catch (error: unknown) {
      await closeAfterFailure(session, error);
    }
    await session.close();
  }, deps.timers);
}

const POLICY_CONNECT_TIMEOUT_MS = 10_000;
const POLICY_QUERY_TIMEOUT_MS = 15_000;

function openPostgresPolicySession(url: string): PublishPolicySession {
  const { pool, sqlClient } = createPgPool({
    connectionString: url,
    dbScope: appPostgresDbScope(),
    max: 1,
    connectionTimeoutMillis: POLICY_CONNECT_TIMEOUT_MS,
    query_timeout: POLICY_QUERY_TIMEOUT_MS,
  });
  return {
    sqlClient,
    close: () => pool.end(),
  };
}

async function main(): Promise<void> {
  const env = secretsEnv(
    process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV
  );
  await refreshSecretsIntoEnv();
  const secrets = createScriptSecretStore();
  const url = (await secrets.getRequired('DATABASE_URL')).readSecretValue();
  if (!isProductionEnv(env))
    await assertNonProdDatabaseUrlForTooling(url, PRODUCTION_ENV_NAMES, {
      surface: 'publish-permission-policy',
      secretsEnv: env.env,
    });
  const usageLimitsJson = process.env['USAGE_LIMITS_JSON']?.trim();
  await runPublishPolicy({
    openSession: () => openPostgresPolicySession(url),
    clock: wallClock,
    timers: wallTimers,
    config: {
      adminAccountIds: ENV_FILES[env.env]?.worker.admin_account_ids ?? [],
      ...(usageLimitsJson ? { usageLimitsJson } : {}),
    },
  });
}

if (import.meta.main) {
  await main();
}
