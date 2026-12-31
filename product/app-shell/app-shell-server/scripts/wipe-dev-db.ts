// @io-wall-ok process environment random

import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import {
  assertDevelopmentWipeTarget,
  normalizeDatabaseUrlForCompare,
} from '@platform/database-url-policy-shared/database-url-policy';
import { createLogger } from '@platform/logger-shared/logger';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { resolveSecretsScope } from '@platform/secrets-config-server/secrets-scope';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { raw } from '@platform/sql-shared/sql';
import { reconcilePostgres } from '@product/app-shell-server/reconcile-postgres';
import { readDevVarsDatabaseUrl } from '@product/infra-database-server/dev-vars';
import { PRODUCTION_ENV_NAMES } from '@product/infra-shared/envs';
import { PRODUCT_CONFIG } from '@product/infra-storage-shared/product-config';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const REPO_ROOT = join(import.meta.dirname, '../../../..');
const configStore = createRepoTreeObjectStore({ rootDir: REPO_ROOT });

async function resolveSecretsEnvForWipe(): Promise<string> {
  const fromEnv = process.env['SECRETS_ENV']?.trim() ?? '';
  if (fromEnv.length > 0) return fromEnv;
  return (await resolveSecretsScope(configStore)).env;
}

function isPostgresUrl(url: string): boolean {
  return url.startsWith('postgresql://') || url.startsWith('postgres://');
}

function resolveDatabaseUrlForWipe(): string {
  const fromDevVars = readDevVarsDatabaseUrl();
  const target =
    fromDevVars !== null && isPostgresUrl(fromDevVars)
      ? fromDevVars
      : (process.env['DATABASE_URL'] ?? '').trim();
  assert.nonEmptyString(
    target,
    'db:wipe:dev requires DATABASE_URL from `.dev.vars` or secrets-run ' +
      '(secrets env `dev`). Run `bun run db:wipe:dev` after setup.',
    { surface: 'api:wipe-dev' }
  );
  return target;
}

async function main(): Promise<void> {
  const log = createLogger({ name: 'api:wipe-dev', now: wallClock.now });
  const databaseUrl = resolveDatabaseUrlForWipe();
  assertDevelopmentWipeTarget(databaseUrl, {
    secretsEnv: await resolveSecretsEnvForWipe(),
    productionEnvs: PRODUCTION_ENV_NAMES,
    productionUrl: process.env['PRODUCTION_DATABASE_URL'],
    productionHostnames: PRODUCT_CONFIG.postgres.productionHostnames,
  });

  const target = normalizeDatabaseUrlForCompare(databaseUrl);
  log.info('wiping development database', { target });
  process.stdout.write(`[api:wipe-dev] wiping ${target}\n`);

  const dbScope = appPostgresDbScope();
  const { pool, sqlClient } = createPgPool({
    connectionString: databaseUrl,
    dbScope,
    max: 1,
  });
  try {
    await sqlClient.run(raw('DROP SCHEMA public CASCADE'));
    await sqlClient.run(raw('CREATE SCHEMA public'));
    log.info('public schema dropped and recreated; reconciling');
    await reconcilePostgres({
      sqlClient,
      logger: log,
      dbScope,
      clock: wallClock,
      createId: () => crypto.randomUUID(),
    });
    log.info('wipe + reconcile finished');
    process.stdout.write(
      '[api:wipe-dev] completed (schema empty + reconciled)\n'
    );
  } finally {
    await pool.end();
  }
}

await main().catch((error: unknown) => {
  assert.fail('api:wipe-dev failed', { error });
});
