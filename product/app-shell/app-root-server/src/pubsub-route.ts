import type { PubSub } from '@platform/pubsub-shared/interface';
import { connectAtHome } from '@platform/pubsub-websocket-server/hub-upgrade';
import { skipLinkedSubscriptionPrefetch } from '@platform/sign-in-shared/linked-subscription-prefetch';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { getRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { isAuthErrorBody } from '@platform/sync-engine-server/auth-error';
import { isOutdatedLink } from '@platform/sync-engine-server/sync-protocol-gate';
import { isUuid } from '@platform/uuid-shared/uuid';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import { pubsubTopicsForActor } from '@product/app-pubsub-server/actor-topics';
import { liveHubs } from '@product/app-pubsub-server/hub-routes';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import {
  isMuxEnabledForSubject,
  readFeatureFlagOverrides,
} from '@product/app-root-shared/feature-flags';
import { resolveSessionReplayAuth } from '@product/app-root-shared/query-auth';
import {
  apiRequestAsyncLocalStorage,
  requireRequestStore,
} from '@product/app-root-shared/request-scope';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import {
  ANON_ID_HEADER,
  sessionAccountId,
} from '@product/auth-shared/auth-context';
import { type Context, Hono } from 'hono';
import { PUBSUB_HEALTH_TOPIC } from './pubsub-health-topic';

function sessionRequest(request: Request): Request {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  const token = url.searchParams.get('token')?.trim() ?? '';
  const anonId = url.searchParams.get('anonId')?.trim() ?? '';
  if (token.length > 0) headers.set('Authorization', `Bearer ${token}`);
  if (anonId.length > 0) headers.set(ANON_ID_HEADER, anonId);
  return new Request(url, { headers });
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

function resolveUpgradeSession(
  request: Request,
  db: SqlClient,
  prefetch: ComposedSubServers['prefetchPubsubTopics']
) {
  const deviceId = request.headers.get(ANON_ID_HEADER)?.trim();
  if (
    prefetch === undefined ||
    !isUuid(deviceId) ||
    getRequestReadScope(db) === undefined
  ) {
    return resolveSessionReplayAuth(request);
  }
  const hasBearer =
    request.headers.get('Authorization')?.startsWith('Bearer ') === true;
  if (hasBearer) skipLinkedSubscriptionPrefetch(db);
  prefetch({
    db,
    deviceId,
    hasBearer,
    nowMs: requireRequestStore().clock.now(),
  });
  return resolveSessionReplayAuth(request, db);
}

async function handlePubSubUpgrade(
  c: Context<ApiHonoEnv>,
  servers: ComposedSubServers
): Promise<Response> {
  if (isOutdatedLink(c.req.url))
    return c.json({ error: 'upgrade_required' }, 403);
  const store = requireRequestStore();
  const db = withPostgresReadBatching(store.sqlClient, { lanes: 1 });
  const hub = c.env?.PUBSUB_HUB;
  const upgrade = isWebSocketUpgrade(c.req.raw);
  const prefetch =
    upgrade && hub !== undefined && db !== store.sqlClient
      ? servers.prefetchPubsubTopics
      : undefined;
  const auth = await apiRequestAsyncLocalStorage.run(
    { ...store, sqlClient: db },
    () => resolveUpgradeSession(sessionRequest(c.req.raw), db, prefetch)
  );
  if (isAuthErrorBody(auth)) {
    return c.json(auth, 401);
  }
  if (!upgrade) {
    return c.json({ error: 'upgrade_required' }, 426);
  }
  if (hub === undefined) return c.json({ error: 'unavailable' }, 503);
  const accountId = sessionAccountId(auth);
  const featureTopics = await servers.pubsubTopics({
    actorId: auth.actorId,
    deviceId: auth.deviceId,
    accountId,
    db,
    nowMs: store.clock.now(),
  });
  const muxEnabled = isMuxEnabledForSubject(
    { accountId, actorId: auth.actorId },
    readFeatureFlagOverrides(c.env ?? {})
  );
  return connectAtHome(
    { hubs: hub, ring: liveHubs },
    c.req.raw,
    pubsubTopicsForActor(auth.actorId, featureTopics),
    muxEnabled
      ? {
          mux: true,
          identity: {
            actorId: auth.actorId,
            deviceId: auth.deviceId,
            accountId,
          },
        }
      : undefined
  );
}

export function createPubSubApp(
  servers: ComposedSubServers,
  explicitPubSub?: PubSub
) {
  return new Hono<ApiHonoEnv>()
    .get('/pubsub/health', async (c) => {
      const pubsub =
        explicitPubSub ??
        apiRequestAsyncLocalStorage.getStore()?.pubsub ??
        serverPubSub();
      if (pubsub === undefined) return c.json({ error: 'unavailable' }, 503);
      try {
        await pubsub.publish(PUBSUB_HEALTH_TOPIC, { ok: true });
      } catch {
        return c.json({ error: 'unavailable' }, 503);
      }
      return c.body(null, 204);
    })
    .get('/pubsub', (c) => handlePubSubUpgrade(c, servers));
}
