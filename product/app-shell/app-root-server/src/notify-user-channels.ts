import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  type NotifyChannelsOptions,
  notifyChannels,
} from '@platform/sync-engine-server/notify-channels';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { userTopic } from '@product/app-module-shared/sync';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { nextComposedCheckpoint } from './outbox-drain';

export type NotifyUserChannelsOptions = {
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly checkpoint?: string;
  readonly sql?: SqlClient;
  readonly now?: () => number;
  readonly pubsub?: PubSub | undefined;
  readonly numbers?: NotifyChannelsOptions['numbers'];
};

function resolveNotifyContext(options: NotifyUserChannelsOptions) {
  const store = apiRequestAsyncLocalStorage.getStore();
  const sql = options.sql ?? store?.sqlClient;
  const now =
    options.now ?? (store === undefined ? undefined : () => store.clock.now());
  const pubsub = options.pubsub ?? store?.pubsub ?? serverPubSub();
  if (sql === undefined || now === undefined || pubsub === undefined) {
    return null;
  }
  return { sql, now, pubsub };
}

function optionalFanout(options: NotifyUserChannelsOptions, now: () => number) {
  const rows =
    options.rows !== undefined && Object.keys(options.rows).length > 0
      ? options.rows
      : undefined;
  const checkpoint =
    options.checkpoint ??
    (rows !== undefined ? nextComposedCheckpoint(now) : undefined);
  return {
    ...(options.tables !== undefined && options.tables.length > 0
      ? { tables: options.tables }
      : {}),
    ...(rows !== undefined ? { rows } : {}),
    ...(checkpoint !== undefined ? { checkpoint } : {}),
  };
}

export async function notifyUserChannels(
  userIds: readonly string[],
  label: string,
  options: NotifyUserChannelsOptions = {}
): Promise<void> {
  const ctx = resolveNotifyContext(options);
  if (ctx === null) return;
  const topics = [...new Set(userIds.filter((id) => id.length > 0))].map((id) =>
    userTopic(id)
  );
  if (topics.length === 0) return;
  await notifyChannels({
    pubsub: ctx.pubsub,
    sql: ctx.sql,
    topics,
    ...optionalFanout(options, ctx.now),
    ...(options.numbers === undefined ? {} : { numbers: options.numbers }),
    label,
    now: ctx.now,
  });
}
