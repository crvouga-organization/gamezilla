import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { WebSocketPubSubCredentials } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { HeldTopicProgram } from '@platform/sync-engine-client/held-topic-program';
import type {
  GetFreshAuthToken,
  SyncClientAuth,
} from '@platform/sync-engine-client/sync-http-client';
import {
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import type { Random } from '@platform/uuid-shared/create-id';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { parseClientConfigRows } from '@product/app-config-shared/parse-client-config';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import type { ChannelsCtx } from '@product/app-module-shared/sync';
import { canSubscribeToTopic } from '@product/app-module-shared/sync';
import type { DeviceOnlyTopics } from './sync-engine-pool';

export async function readPubSubUrlFromLocalDb(
  db: SqlClient
): Promise<string | null> {
  const rows = await db.query(sql<{
    id: string;
    value: unknown;
    deleted_at: string | null;
  }>`
    SELECT id, value, deleted_at
    FROM client_config
    WHERE id = ${ClientConfigKey.pubsubUrl}
      AND deleted_at IS NULL
    LIMIT 1
  `);
  const config = parseClientConfigRows(rows);
  const url = config.pubsub_url?.trim() ?? '';
  return url.length > 0 ? url : null;
}

export type ClientPubSubArgs = {
  readonly url: string;
  readonly credentials: WebSocketPubSubCredentials;
  readonly timers: Timers;
  readonly random: Random;
  readonly logger: Logger;
};

export function sessionPubSubCredentials(args: {
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
}): WebSocketPubSubCredentials {
  return async (fresh) => {
    const existing = fresh ? null : args.auth.getSessionToken();
    const token =
      existing !== null && existing.length > 0
        ? existing
        : ((await args.getFreshAuthToken?.({ skipCache: true })) ?? null);
    return {
      [SYNC_PROTOCOL_PARAM]: String(SYNC_PROTOCOL_VERSION),
      anonId: args.auth.getDeviceId() ?? '',
      ...(token !== null && token.length > 0 ? { token } : {}),
    };
  };
}

export function pubsubSocketUrl(synced: string, apiUrl: string): string {
  const url = new URL(synced, apiUrl);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  if (url.protocol === 'http:') url.protocol = 'ws:';
  return url.toString();
}

export function appHeldTopicProgram(
  app: ComposedSubs,
  module: string | undefined,
  canSubscribe: typeof canSubscribeToTopic | undefined
): HeldTopicProgram | undefined {
  if (
    !module ||
    !('sqliteTopicMap' in app) ||
    app.sqliteTopicMap !== app.topicMap
  )
    return;
  return { module, filter: canSubscribe === canSubscribeToTopic };
}

export function createMembershipChannels(args: {
  readonly auth: SyncClientAuth;
  readonly userId: string;
  readonly canSubscribe?: typeof canSubscribeToTopic | undefined;
  readonly deviceOnlyTopics?: DeviceOnlyTopics | undefined;
}): {
  readonly getChannelsCtx: () => ChannelsCtx;
  readonly onBindTopicRefresh: (refresh: () => void) => void;
  readonly canSubscribe: typeof canSubscribeToTopic;
} {
  return {
    onBindTopicRefresh: (refresh) => args.deviceOnlyTopics?.bind(refresh),
    canSubscribe: (topic, ctx) =>
      args.canSubscribe?.(topic, ctx) !== false &&
      !args.deviceOnlyTopics?.has(topic, ctx.actorId),
    getChannelsCtx: () => ({
      actorId: args.auth.getAccountId() ?? args.userId,
    }),
  };
}
