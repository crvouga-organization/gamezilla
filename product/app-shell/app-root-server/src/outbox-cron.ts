import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { ConflictBackoff } from '@platform/sql-client-shared/conflict-retry';
import { retryingConflicts } from '@platform/sql-client-shared/conflict-retry';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  assertSecretsEnvBinding,
  postgresConnectionString,
  readDeploymentProtection,
  readOptionalDatabaseUrlOverride,
  workerEnvToSecretRecord,
} from '@product/app-root-shared/env';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import { createApiSecretStore } from '@product/app-root-shared/secret-store';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import {
  observeDbOpen,
  wrapSqlClientForObservability,
} from '@product/app-root-shared/wrap-sql-client';
import { assertNonProdDatabaseUrl } from '@product/infra-storage-shared/database-url-policy';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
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
    'product/app-shell/app-root-server/src/outbox-cron.ts',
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
