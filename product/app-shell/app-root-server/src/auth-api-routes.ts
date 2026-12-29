import { withPostgresTransactionBatching } from '@platform/sql-client-postgres-server/batch-postgres-tx';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';
import { settleAfterResponse } from './after-response';
import { notifyUserChannels } from './notify-user-channels';
import type { SaveAuthHintCache } from './resolve-save-auth';

function wrapIdentitySqlClient(sqlClient: SqlClient): SqlClient {
  const readBatched = withPostgresReadBatching(sqlClient, { lanes: 1 });
  if (readBatched === sqlClient) return sqlClient;
  return propagateRequestMeta(readBatched, {
    ...('dbScope' in readBatched && readBatched.dbScope !== undefined
      ? { dbScope: readBatched.dbScope }
      : {}),
    connect: () => readBatched.connect(),
    disconnect: () => readBatched.disconnect(),
    prepare: (query) => readBatched.prepare(query),
    query: (query) => readBatched.query(query),
    run: (query) => readBatched.run(query),
    transaction: (fn, mode) =>
      readBatched.transaction(
        (tx) => fn(withPostgresTransactionBatching(tx)),
        mode
      ),
  });
}

export function buildAuthApiRoutes(
  env: Pick<ServerEnv, 'clock' | 'createId' | 'events'>,
  nextCheckpoint: () => string,
  authHintCache?: SaveAuthHintCache
) {
  const routes = new AuthApiRoutes(
    env.clock,
    env.createId,
    ({ userIds, tables, numbers, readRows }) => {
      const request = apiRequestAsyncLocalStorage.getStore();
      return settleAfterResponse(async () => {
        let rows: Awaited<ReturnType<NonNullable<typeof readRows>>>;
        try {
          rows = await readRows?.();
        } finally {
          await notifyUserChannels(userIds, 'auth-domain-write', {
            tables,
            numbers,
            ...(rows === undefined
              ? {}
              : { rows, checkpoint: nextCheckpoint() }),
            ...(request === undefined ? {} : { sql: request.sqlClient }),
            now: () => env.clock.now(),
            pubsub: env.events ?? undefined,
          });
        }
      });
    },
    {
      revocationPublisher: env.events ?? null,
      ...(authHintCache === undefined
        ? {}
        : {
            onAuthResolved: (request, auth) => {
              authHintCache.remember(request, auth);
            },
          }),
    }
  ).build();

  return new Hono<ApiHonoEnv<AuthContext>>()
    .use('/identity/*', async (c, next) => {
      const sqlClient = c.get('sqlClient');
      const batched = wrapIdentitySqlClient(sqlClient);
      if (batched === sqlClient) {
        await next();
        return;
      }
      c.set('sqlClient', batched);
      const store = apiRequestAsyncLocalStorage.getStore();
      if (store === undefined) {
        await next();
        return;
      }
      await apiRequestAsyncLocalStorage.run(
        { ...store, sqlClient: batched },
        next
      );
    })
    .route('/', routes);
}
