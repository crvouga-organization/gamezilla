// @api-wall-ok
// @io-wall-ok process environment

import { hostname } from 'node:os';
import { join } from 'node:path';
import { assertNonProdDatabaseUrlForTooling } from '@product/infra-database-server/database-url-policy-tooling';
import { readDevVarsDatabaseUrl } from '@product/infra-database-server/dev-vars';
import { fetchSecret } from '@product/infra-database-server/secret-io';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { seedStarterContent } from '@product/game-puzzle-shared/starter-content';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { isProductionEnv } from '@product/infra-shared/env-file';
import { PRODUCTION_ENV_NAMES, secretsEnv } from '@product/infra-shared/envs';
import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import { reconcileKvPostgres } from '@platform/kv-postgres-shared/reconcile-postgres';
import type { Logger } from '@platform/logger-shared/logger';
import { createLogger } from '@platform/logger-shared/logger';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { createScriptSecretStore } from '@platform/secret-store-shared/create-script-secret-store';
import { resolveSecretsScope } from '@platform/secrets-config-server/secrets-scope';
import {
  createPgPool,
  openPgClient,
} from '@platform/sql-client-postgres-server/connect';
import { pingPostgres } from '@platform/sql-client-postgres-server/ping';
import { postgresRejectsStartupSearchPathOption } from '@platform/sql-client-postgres-shared/session-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { runWithSqlSavepoint } from '@platform/sql-client-shared/statements';
import sql from '@platform/sql-shared/sql';
import { prepareTurnGames } from '@platform/turn-game-shared/game-rules';
import { migrationDeadline, remainingMigrationMs } from './index-deadline';
import {
  disconnectAfterFailure,
  formatMigrateErrorDetail,
  runWithMigrateRetries,
} from './migrate-retry';
import {
  type DeclaredSchemaDeps,
  withReconcileLock,
} from './reconcile-declared-schemas';
import {
  reconcilePostgres,
  reconcileWorkloadIndexesWhenDue,
} from './reconcile-postgres';
import { type ClaimOutcome, claimDataRelease } from './release-order';
import { seedPlatformPacks } from './seed-platform-packs';

const REPO_ROOT = join(import.meta.dirname, '../../../..');
const configStore = createRepoTreeObjectStore({ rootDir: REPO_ROOT });
const now = wallClock.now;
const timers = wallTimers;

const WAIT_FOR_POSTGRES_MS = 60_000;
const WAIT_FOR_POSTGRES_RETRY_MS = 1_000;
const WAIT_FOR_POSTGRES_MAX_ATTEMPTS = Math.ceil(
  WAIT_FOR_POSTGRES_MS / WAIT_FOR_POSTGRES_RETRY_MS
);

type MigratePhase = 'all' | 'schema' | 'indexes' | 'packs';

export type MigratePostgresAppOptions = {
  readonly wait?: boolean;
  readonly phase?: MigratePhase;
  readonly databaseUrl?: string;
};

function preferLocalSecretsOnly(): boolean {
  const raw = process.env['LOCAL_SECRETS']?.trim().toLowerCase() ?? '';
  return raw === '1' || raw === 'true';
}

function isPostgresUrl(url: string): boolean {
  return url.startsWith('postgresql://') || url.startsWith('postgres://');
}

export function selectMigrateDatabaseUrl(candidates: {
  readonly override?: string | undefined;
  readonly live?: string | undefined;
  readonly injected?: string | undefined;
}): string | undefined {
  for (const candidate of [
    candidates.override,
    candidates.live,
    candidates.injected,
  ]) {
    const url = candidate?.trim() ?? '';
    if (isPostgresUrl(url)) return url;
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => timers.setTimeout(resolve, ms));
}

async function resolveSecretsEnvForMigrate(): Promise<string> {
  const fromEnv = process.env['SECRETS_ENV']?.trim() ?? '';
  if (fromEnv.length > 0) return fromEnv;
  return (await resolveSecretsScope(configStore)).env;
}

async function fetchLiveDatabaseUrl(): Promise<string | undefined> {
  if (preferLocalSecretsOnly()) return undefined;
  try {
    return await fetchSecret('DATABASE_URL');
  } catch (error: unknown) {
    createLogger({ name: 'api:db:migrate', now }).info(
      'live DATABASE_URL unavailable; falling back to local configuration',
      { error: error instanceof Error ? error.message : String(error) }
    );
    return undefined;
  }
}

async function resolveDatabaseUrlForMigrate(
  override: string | undefined
): Promise<string> {
  const explicit = selectMigrateDatabaseUrl({ override });
  if (explicit !== undefined) return explicit;

  const live = await fetchLiveDatabaseUrl();
  const selected = selectMigrateDatabaseUrl({
    live,
    injected: process.env['DATABASE_URL'],
  });
  if (selected !== undefined) return selected;

  const fromDevVars = readDevVarsDatabaseUrl();
  if (fromDevVars !== null && isPostgresUrl(fromDevVars)) {
    return fromDevVars;
  }
  const store = createScriptSecretStore();
  return (await store.getRequired('DATABASE_URL')).readSecretValue();
}

async function assertMigrateDatabasePolicy(databaseUrl: string): Promise<void> {
  const secretsEnvName = await resolveSecretsEnvForMigrate();
  if (isProductionEnv(secretsEnv(secretsEnvName))) return;
  await assertNonProdDatabaseUrlForTooling(databaseUrl, PRODUCTION_ENV_NAMES, {
    surface: 'api:db:migrate',
    secretsEnv: secretsEnvName,
  });
}

type PostgresReachWait = {
  readonly started: number;
  readonly deadline: number;
  lastError: unknown;
};

type PostgresReachOutcome = 'reached' | 'timed-out';

async function attemptPostgresReach(
  databaseUrl: string,
  log: Logger,
  wait: PostgresReachWait,
  attempt: number
): Promise<PostgresReachOutcome | undefined> {
  remainingMigrationMs(wallClock, wait.deadline);
  if (now() - wait.started >= WAIT_FOR_POSTGRES_MS) return 'timed-out';
  try {
    await pingPostgres(databaseUrl, timers);
    if (attempt > 1) {
      log.info('postgres reachable for migrate', {
        attempt,
        elapsedMs: now() - wait.started,
      });
    }
    return 'reached';
  } catch (error) {
    wait.lastError = error;
    if (attempt === 1 || attempt % 5 === 0) {
      log.info('waiting for postgres before migrate', {
        attempt,
        elapsedMs: now() - wait.started,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await sleep(WAIT_FOR_POSTGRES_RETRY_MS);
    return undefined;
  }
}

async function waitForPostgresReachable(
  databaseUrl: string,
  log: Logger,
  deadline: number
): Promise<void> {
  const wait: PostgresReachWait = { started: now(), lastError: null, deadline };
  for (let index = 0; index < WAIT_FOR_POSTGRES_MAX_ATTEMPTS; index++) {
    const outcome = await attemptPostgresReach(
      databaseUrl,
      log,
      wait,
      index + 1
    );
    if (outcome === 'reached') return;
    if (outcome === 'timed-out') break;
  }

  assert.fail('postgres did not become reachable before reconcile', {
    timeoutMs: WAIT_FOR_POSTGRES_MS,
    lastError:
      wait.lastError instanceof Error
        ? wait.lastError.message
        : String(wait.lastError),
  });
}

type MigratePhaseDeps = {
  readonly sqlClient: SqlClient;
  readonly logger: Logger;
  readonly dbScope: ReturnType<typeof appPostgresDbScope>;
  readonly clock: Clock;
  readonly indexDeadline: number;
  readonly createId: () => string;
};

async function executeMigratePhase(
  phase: MigratePhase,
  deps: MigratePhaseDeps
): Promise<void> {
  if (phase === 'indexes') {
    const outcome = await reconcileWorkloadIndexesWhenDue(deps);
    deps.logger.info(`postgres workload indexes ${outcome}`);
    return;
  }
  if (phase === 'packs') {
    await seedPlatformPacks({
      sqlClient: deps.sqlClient,
      logger: deps.logger,
      clock: deps.clock,
    });
    return;
  }
  await reconcilePostgres({
    ...deps,
    skipIndexReconcile: phase === 'schema',
  });
  await prepareTurnGames(TURN_GAMES);
  await deps.sqlClient.transaction((tx) =>
    seedStarterContent(tx, GAME_DEFINITIONS, deps.clock.now())
  );
  const done =
    phase === 'schema'
      ? 'schema + kv + IdP; autoidx runs as its own phase'
      : 'schema + kv + IdP + autoidx';
  deps.logger.info(
    `postgres reconciled (${done}; matchmaking reconciles on first request)`
  );
  process.stdout.write(
    `[api:db:migrate] reconciled (${done}; matchmaking reconciles on first request)\n`
  );
}

async function runMigrateOnce(
  databaseUrl: string,
  phase: MigratePhase,
  indexDeadline: number
): Promise<void> {
  await assertMigrateDatabasePolicy(databaseUrl);
  const dbScope = appPostgresDbScope();
  const { sqlClient } = await openPgClient({
    connectionString: databaseUrl,
    dbScope,
    ensureSchema: phase === 'all' || phase === 'schema',
    clientOptions: {
      connectionTimeoutMillis: Math.min(
        10_000,
        remainingMigrationMs(wallClock, indexDeadline)
      ),
    },
  });
  const log = createLogger({ name: 'api:db:migrate', now });
  const deps: MigratePhaseDeps = {
    sqlClient,
    logger: log,
    dbScope,
    clock: wallClock,
    indexDeadline,
    createId: () =>
      `${hostname()}:${String(process.pid)}:${String(wallClock.now())}`,
  };
  try {
    await executeMigratePhase(phase, deps);
  } catch (error: unknown) {
    await disconnectAfterFailure(
      () => sqlClient.disconnect(),
      error,
      'api:db:migrate'
    );
  }
  await sqlClient.disconnect();
}

export async function migratePostgresApp(
  options: MigratePostgresAppOptions = {}
): Promise<void> {
  const log = createLogger({ name: 'api:db:migrate', now });
  const deadline = migrationDeadline(
    wallClock,
    process.env['RELEASE_DEADLINE']
  );
  const databaseUrl = await resolveDatabaseUrlForMigrate(options.databaseUrl);
  if (options.phase !== 'packs') assertConcurrentIndexConnection(databaseUrl);
  if (options.wait) {
    await assertMigrateDatabasePolicy(databaseUrl);
    await waitForPostgresReachable(databaseUrl, log, deadline);
  }

  await runWithMigrateRetries(
    {
      log,
      clock: wallClock,
      timers,
      deadline,
      operation: 'api:db:migrate',
      onExhausted: (lastError) => {
        const detail = formatMigrateErrorDetail(lastError);
        assert.fail('api:db:migrate failed after transient-error retries', {
          summary: detail.summary,
          ...detail.context,
        });
      },
    },
    () => runMigrateOnce(databaseUrl, options.phase ?? 'all', deadline)
  );
}

function assertConcurrentIndexConnection(databaseUrl: string): void {
  if (postgresRejectsStartupSearchPathOption(databaseUrl)) {
    throw new Error(
      'Postgres migrations require a direct connection. The configured pooler wraps each query in a transaction, which prevents concurrent index operations.'
    );
  }
}

function isUndefinedKvTableError(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '42P01'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /no such table|does not exist/i.test(msg);
}

async function ensureKvTableForReleaseClaim(
  tx: SqlClient,
  deps: Pick<DeclaredSchemaDeps, 'dbScope' | 'logger'>
): Promise<void> {
  await runWithSqlSavepoint({
    tx,
    name: 'claim_kv_present',
    run: async () => {
      await tx.query(sql<{ one: number }>`SELECT 1 AS one FROM kv LIMIT 1`);
    },
    shouldRethrow: (error) => !isUndefinedKvTableError(error),
    onRollback: async () => {
      await reconcileKvPostgres(tx, deps.logger, {
        dbScope: deps.dbScope,
        alreadyInTransaction: true,
        skipAdvisoryLock: true,
        skipStorageOptimizations: true,
      });
    },
  });
}

export function claimPostgresDataRelease(
  deps: Pick<DeclaredSchemaDeps, 'sqlClient' | 'dbScope' | 'logger'>,
  sequence: number
): Promise<ClaimOutcome> {
  return withReconcileLock(deps, async (tx) => {
    await ensureKvTableForReleaseClaim(tx, deps);
    return claimDataRelease(new KvImplPostgres(tx, now), sequence);
  });
}

export async function claimReleaseData(
  sequence: number,
  databaseUrl?: string
): Promise<ClaimOutcome> {
  const url = await resolveDatabaseUrlForMigrate(databaseUrl);
  assertConcurrentIndexConnection(url);
  await assertMigrateDatabasePolicy(url);
  const dbScope = appPostgresDbScope();
  const logger = createLogger({ name: 'api:release:claim', now });
  const deadline = migrationDeadline(
    wallClock,
    process.env['RELEASE_DEADLINE']
  );
  return runWithMigrateRetries(
    {
      log: logger,
      clock: wallClock,
      timers,
      deadline,
      operation: 'api:release:claim',
    },
    async () => {
      const remainingMs = remainingMigrationMs(wallClock, deadline);
      const { pool, sqlClient } = createPgPool({
        connectionString: url,
        dbScope,
        max: 1,
        connectionTimeoutMillis: Math.min(10_000, remainingMs),
        query_timeout: Math.min(30_000, remainingMs),
      });
      let outcome: ClaimOutcome;
      try {
        outcome = await claimPostgresDataRelease(
          { sqlClient, dbScope, logger },
          sequence
        );
      } catch (error: unknown) {
        return await disconnectAfterFailure(
          () => pool.end(),
          error,
          'api:release:claim'
        );
      }
      await pool.end();
      return outcome;
    }
  );
}
