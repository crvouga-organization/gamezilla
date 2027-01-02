import type {
  HubMuxGrantsOutcome,
  HubMuxIdentity,
  HubMuxRebindOutcome,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import type { AuthProvider } from '@platform/sign-in-shared/auth-provider-module';
import { skipLinkedSubscriptionPrefetch } from '@platform/sign-in-shared/linked-subscription-prefetch';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { isUuid } from '@platform/uuid-shared/uuid';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import { pubsubTopicsForActor } from '@product/app-pubsub-server/actor-topics';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import {
  ANON_ID_HEADER,
  appAuth,
  sessionAccountId,
} from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import type { AppMuxHandlerDeps } from './mux-dispatch';

type SessionVerifier = AppMuxHandlerDeps['verifySession'];
type GrantsResolver = NonNullable<AppMuxHandlerDeps['refreshGrants']>;
const serverSessionVerifiers = new WeakMap<object, SessionVerifier>();
const serverGrantsResolvers = new WeakMap<object, GrantsResolver>();

export function verifyServerSession(
  app: object,
  identity: HubMuxIdentity,
  token: string
): Promise<HubMuxRebindOutcome> {
  const verify = serverSessionVerifiers.get(app);
  if (verify === undefined) {
    return Promise.resolve({
      kind: 'revoked',
      reason: 'session_revoked',
      epoch: 0,
    });
  }
  return verify(identity, token);
}

export function resolveServerPubSubGrants(
  app: object,
  identity: HubMuxIdentity,
  token: string | undefined
): Promise<HubMuxGrantsOutcome> {
  const resolve = serverGrantsResolvers.get(app);
  if (resolve === undefined) {
    return Promise.resolve({ kind: 'retry' });
  }
  return resolve(identity, token);
}

async function revokedOutcomeForDevice(
  db: Awaited<ReturnType<ServerEnv['openSqlClient']>>,
  deviceId: string
): Promise<{
  readonly kind: 'revoked';
  readonly reason: string;
  readonly epoch: number;
}> {
  const deleted = await db.query(sql<{ readonly id: string }>`
    SELECT u.id FROM auth_account_devices d
    JOIN auth_users u ON u.id = d.user_id
    WHERE d.device_id = ${deviceId} AND u.deleted_at IS NOT NULL
    ORDER BY d.id LIMIT 1`);
  return {
    kind: 'revoked',
    reason: deleted.length > 0 ? 'account_withdrawn' : 'session_revoked',
    epoch: 0,
  };
}

async function checkVerifiedSession(
  env: ServerEnv,
  sessionAuth: SessionAuth,
  identity: HubMuxIdentity,
  token: string
): Promise<HubMuxRebindOutcome> {
  const db = withScopedRequestCache(
    await env.openSqlClient({ connections: 1 })
  );
  try {
    const request = new Request('https://mux.internal/api/auth/rebind', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        [ANON_ID_HEADER]: identity.deviceId,
      },
    });
    skipLinkedSubscriptionPrefetch(db);
    const resolved = appAuth(
      await sessionAuth.resolveAuthContext(db, request, true)
    );
    const matches =
      resolved !== null &&
      resolved.myId === identity.actorId &&
      sessionAccountId(resolved) === identity.accountId &&
      resolved.deviceId === identity.deviceId;
    if (matches) return { kind: 'ok' };
    return await revokedOutcomeForDevice(db, identity.deviceId);
  } catch {
    return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
  } finally {
    await db.disconnect().catch(() => undefined);
  }
}

async function checkAndResolveGrants(args: {
  readonly env: ServerEnv;
  readonly sessionAuth: SessionAuth;
  readonly servers: ComposedSubServers;
  readonly identity: HubMuxIdentity;
  readonly token: string | undefined;
}): Promise<HubMuxGrantsOutcome> {
  const { env, sessionAuth, servers, identity, token } = args;
  const trimmed = token?.trim() ?? '';
  if (identity.accountId !== null && trimmed.length === 0) {
    return { kind: 'retry', rebind: true };
  }
  const db = withScopedRequestCache(
    await env.openSqlClient({ connections: 1 })
  );
  try {
    const headers = new Headers({ [ANON_ID_HEADER]: identity.deviceId });
    if (identity.accountId !== null) {
      headers.set('Authorization', `Bearer ${trimmed}`);
    }
    const request = new Request(
      'https://mux.internal/api/auth/grants-refresh',
      { method: 'POST', headers }
    );
    skipLinkedSubscriptionPrefetch(db);
    const resolved = appAuth(
      await sessionAuth.resolveAuthContext(
        db,
        request,
        identity.accountId !== null
      )
    );
    const matches =
      resolved !== null &&
      resolved.myId === identity.actorId &&
      sessionAccountId(resolved) === identity.accountId &&
      resolved.deviceId === identity.deviceId;
    if (!matches) {
      return await revokedOutcomeForDevice(db, identity.deviceId);
    }
    const featureTopics = await servers.pubsubTopics({
      actorId: identity.actorId,
      deviceId: identity.deviceId,
      accountId: identity.accountId,
      db,
      nowMs: env.clock.now(),
    });
    return {
      kind: 'ok',
      topics: pubsubTopicsForActor(identity.actorId, featureTopics),
    };
  } catch {
    return { kind: 'retry' };
  } finally {
    await db.disconnect().catch(() => undefined);
  }
}

export function registerServerSessionVerifier(
  app: object,
  env: ServerEnv,
  auth: AuthProvider,
  servers: ComposedSubServers
): void {
  const sessionAuth = new SessionAuth(
    auth.server,
    { clock: env.clock, createId: env.createId },
    async (db, resolved) =>
      servers.authorizeSession?.({
        db,
        accountId: resolved.accountId,
        deviceId: resolved.deviceId,
        nowMs: env.clock.now(),
        ...(resolved.synthetic === undefined
          ? {}
          : { synthetic: resolved.synthetic }),
      })
  );
  serverSessionVerifiers.set(app, async (identity, token) => {
    const trimmed = token.trim();
    if (
      trimmed.length === 0 ||
      identity.accountId === null ||
      !isUuid(identity.deviceId)
    ) {
      return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
    }
    return checkVerifiedSession(env, sessionAuth, identity, trimmed);
  });
  serverGrantsResolvers.set(app, async (identity, token) => {
    if (!isUuid(identity.deviceId)) {
      return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
    }
    return checkAndResolveGrants({
      env,
      sessionAuth,
      servers,
      identity,
      token,
    });
  });
}
