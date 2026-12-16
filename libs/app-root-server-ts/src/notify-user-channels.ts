import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { serverPubSub } from '@libs/pubsub-server-ts/server-pubsub';
import { userTopic } from '@libs/sub-shared-ts/sync';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { notifyChannels } from '@pkgs/sync-engine-server-ts/notify-channels';
import { formatCheckpoint } from '@pkgs/sync-engine-shared-ts/commit-checkpoint';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

export type NotifyUserChannelsOptions = {
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly checkpoint?: string;
  readonly sql?: SqlClient;
  readonly now?: () => number;
  readonly pubsub?: PubSub | undefined;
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
    (rows !== undefined ? formatCheckpoint(now(), 0) : undefined);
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
  const topics = userIds
    .filter((id) => id.length > 0)
    .map((id) => userTopic(id));
  if (topics.length === 0) return;
  await notifyChannels({
    pubsub: ctx.pubsub,
    sql: ctx.sql,
    topics,
    ...optionalFanout(options, ctx.now),
    label,
    now: ctx.now,
  });
}
