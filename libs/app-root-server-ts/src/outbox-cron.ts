import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import {
  assertSecretsEnvBinding,
  postgresConnectionString,
  readDeploymentProtection,
  readOptionalDatabaseUrlOverride,
  workerEnvToSecretRecord,
} from '@libs/app-root-shared-ts/env';
import { ApiSecretName } from '@libs/app-root-shared-ts/secret-names';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import {
  observeDbOpen,
  wrapSqlClientForObservability,
} from '@libs/app-root-shared-ts/wrap-sql-client';
import { assertNonProdDatabaseUrl } from '@libs/db-shared-ts/database-url-policy';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { serverPubSub } from '@libs/pubsub-server-ts/server-pubsub';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { ConflictBackoff } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import { retryingConflicts } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import { lazyObjectStore } from './lazy-object-store';
import { createApiObjectStore } from './object-store';
import { openRequestDb } from './open-request-db-postgres';
import type { drainAndNotifyOutbox } from './outbox-drain';
import {
  ROUND_DELIVERY_BATCH_SIZE,
  withRoundConnection,
} from './round-connection';
import { runScheduledOutboxRound } from './scheduled-outbox-round';
import type { ServerHosts } from './server-hosts';

async function resolveCronDbUrl(
  env: ApiWorkerEnv,
  secretStore: ReturnType<typeof createApiSecretStore>,
  secretsEnv: ReturnType<typeof assertSecretsEnvBinding>
): Promise<string> {
  const override = readOptionalDatabaseUrlOverride(env);
  const dbUrl =
    override !== null && override.length > 0
      ? override
      : (await secretStore.getRequired(ApiSecretName.dbUrl)).readSecretValue();
  if (readDeploymentProtection(env) !== 'production') {
    await assertNonProdDatabaseUrl(dbUrl, {
      surface: 'api-worker-cron',
      secretsEnv,
    });
  }
  return dbUrl;
}

export async function openRoundDb(
  connectionString: string,
  clock: Clock,
  onStatement: () => void
) {
  const opened = await observeDbOpen(
    'libs/app-root-server-ts/src/outbox-cron.ts',
    'openRoundDb',
    () =>
      openRequestDb(connectionString, appPostgresDbScope(), {
        now: clock.now,
        onStatement,
      })
  );
  return {
    sqlClient: wrapSqlClientForObservability(opened.sqlClient),
    ping: opened.ping,
    close: async () => {
      if (opened.kind === 'postgres') await opened.pool.end();
    },
  };
}

export async function drainOutboxOnCron(
  env: ApiWorkerEnv,
  ports: {
    readonly consumers?: Pick<
      Parameters<typeof drainAndNotifyOutbox>[0],
      'consumerRegistry' | 'topicMap'
    >;
    readonly hosts?: ServerHosts;
    readonly pubsub?: PubSub | null;
    readonly http: HttpClient;
    readonly clock: Clock;
    readonly createId: ServerEnv['createId'];
    readonly backoff: ConflictBackoff;
  }
): Promise<number> {
  const { http, clock, createId, backoff, hosts } = ports;
  const secretsEnv = assertSecretsEnvBinding(env);
  const secretStore = createApiSecretStore(
    workerEnvToSecretRecord(env),
    clock.now
  );
  const dbUrl = await resolveCronDbUrl(env, secretStore, secretsEnv);
  return withRoundConnection(
    {
      open: (onStatement) =>
        openRoundDb(postgresConnectionString(env, dbUrl), clock, onStatement),
      dbScope: appPostgresDbScope(),
      wait: backoff.wait,
      now: clock.now,
    },
    async (connected, pause, afterBatch) =>
      runScheduledOutboxRound({
        ...ports.consumers,
        ...(hosts === undefined ? {} : { hosts }),
        pubsub:
          ports.pubsub !== undefined ? ports.pubsub : (serverPubSub() ?? null),
        objectStore: lazyObjectStore(() =>
          createApiObjectStore(secretStore, {
            secretsEnv,
            now: clock.now,
            http,
          })
        ),
        db: retryingConflicts(connected, backoff),
        clock,
        createId,
        pause,
        afterBatch,
        limit: ROUND_DELIVERY_BATCH_SIZE,
      })
  );
}
