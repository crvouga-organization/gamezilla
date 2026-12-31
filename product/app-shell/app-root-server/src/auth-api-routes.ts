import type { AuthProvider } from '@platform/sign-in-shared/auth-provider-module';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { withPostgresTransactionBatching } from '@platform/sql-client-postgres-server/batch-postgres-tx';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import { publishAuthRevocation } from '@product/auth-shared/account-privacy';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import type { AuthContext } from '@product/auth-shared/types';
import type { Context } from 'hono';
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

function readSignOutBearer(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match === null) return null;
  const token = match[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

function isSignOutPath(request: Request, pathPrefix: string): boolean {
  if (request.method !== 'POST') return false;
  const { pathname } = new URL(request.url);
  return (
    pathname.endsWith(`${pathPrefix}/sign-out`) ||
    pathname.endsWith(`${pathPrefix}/sign-out-all`)
  );
}

async function resolveSignOutAccountId(
  authServer: AuthServerPort,
  sqlClient: SqlClient,
  token: string
): Promise<string | null> {
  const session = await authServer.verifySessionToken(token, sqlClient);
  if (session === null) return null;
  const linked = session.linkedAccount;
  if (linked !== undefined && linked !== null) {
    return linked.deleted || linked.accountId.length === 0
      ? null
      : linked.accountId;
  }
  return await new ExternalAccountRepository(
    sqlClient
  ).findUserIdByProviderExternalId(authServer.provider, session.externalUserId);
}

async function revokeSignedOutToken(args: {
  readonly token: string;
  readonly accountId: string | null;
  readonly sqlClient: SqlClient;
  readonly env: Pick<ServerEnv, 'clock' | 'events'>;
  readonly authHintCache: SaveAuthHintCache | undefined;
}): Promise<void> {
  args.authHintCache?.invalidateBearer(args.token);
  if (args.accountId === null) return;
  args.authHintCache?.invalidateAccount(args.accountId);
  await publishAuthRevocation({
    publisher: args.env.events ?? null,
    accountId: args.accountId,
    reason: 'signed_out',
    now: args.env.clock.now,
    db: args.sqlClient,
  });
}

export function createAuthRouteRevocationHandler(args: {
  readonly handler: NonNullable<AuthProvider['handler']>;
  readonly pathPrefix: string;
  readonly env: Pick<ServerEnv, 'clock' | 'events'>;
  readonly authHintCache?: SaveAuthHintCache;
}) {
  return async (c: Context<ApiHonoEnv<AuthContext>>): Promise<Response> => {
    if (!isSignOutPath(c.req.raw, args.pathPrefix)) {
      return await args.handler.fetch(c.req.raw);
    }
    const token = readSignOutBearer(c.req.header('authorization'));
    const sqlClient = c.get('sqlClient');
    const authServer = c.get('authServer');
    const accountId =
      token === null
        ? null
        : await resolveSignOutAccountId(authServer, sqlClient, token);
    const response = await args.handler.fetch(c.req.raw);
    if (token !== null && response.ok) {
      await revokeSignedOutToken({
        token,
        accountId,
        sqlClient,
        env: args.env,
        authHintCache: args.authHintCache,
      });
    }
    return response;
  };
}
