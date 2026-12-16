import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { accountMutationEnv } from '@libs/auth-shared-ts/account-mutation-env';
import { serverPubSub } from '@libs/pubsub-server-ts/server-pubsub';
import { userTopic } from '@libs/sub-shared-ts/sync';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { notifyChannels } from '@pkgs/sync-engine-server-ts/notify-channels';
import { topicMapCtxFromEnv } from '@pkgs/sync-engine-shared-ts/topic-map';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import { getComposedTopicMap, nextComposedCheckpoint } from './outbox-drain';
import { outboxNotificationPlan } from './outbox-notification-plan';

export type NotifyUserChannelsOptions = {
  readonly tables?: readonly string[];
  readonly rowsByTopic?: ReadonlyMap<
    Topic,
    Readonly<Record<string, readonly QueryRow[]>>
  >;
  readonly captures?: readonly WriteCaptureSnapshot[];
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
  return { sql, now, pubsub, createId: store?.createId ?? (() => 'notify') };
}

async function resolveCapturedFanout(args: {
  readonly userIds: readonly string[];
  readonly captures: readonly WriteCaptureSnapshot[];
  readonly ctx: NonNullable<ReturnType<typeof resolveNotifyContext>>;
  readonly checkpoint: string | undefined;
}): Promise<{
  readonly topics: readonly Topic[];
  readonly rowsByTopic?: ReadonlyMap<Topic, Record<string, QueryRow[]>>;
  readonly checkpoint?: string;
} | null> {
  const topicMap = getComposedTopicMap();
  if (topicMap === undefined) return null;
  const plan = await outboxNotificationPlan({
    topicMap,
    captures: args.captures,
    notifyUserIds: args.userIds,
    db: args.ctx.sql,
    ctx: topicMapCtxFromEnv(
      accountMutationEnv(args.userIds[0] ?? 'system', {
        clock: { now: args.ctx.now },
        createId: args.ctx.createId,
      })
    ),
  });
  const checkpoint = args.checkpoint ?? nextComposedCheckpoint(args.ctx.now);
  return {
    topics: plan.topics,
    ...(plan.rowsByTopic === undefined
      ? {}
      : { rowsByTopic: plan.rowsByTopic }),
    checkpoint,
  };
}

type ResolvedFanout = {
  readonly topics: readonly Topic[];
  readonly rowsByTopic?: ReadonlyMap<
    Topic,
    Readonly<Record<string, readonly QueryRow[]>>
  >;
  readonly checkpoint?: string;
};

async function resolveFanout(args: {
  readonly userIds: readonly string[];
  readonly options: NotifyUserChannelsOptions;
  readonly ctx: NonNullable<ReturnType<typeof resolveNotifyContext>>;
}): Promise<ResolvedFanout> {
  const { userIds, options, ctx } = args;
  const baseTopics = userIds
    .filter((id) => id.length > 0)
    .map((id) => userTopic(id));
  if (
    options.rowsByTopic === undefined &&
    options.captures !== undefined &&
    options.captures.length > 0
  ) {
    const captured = await resolveCapturedFanout({
      userIds,
      captures: options.captures,
      ctx,
      checkpoint: options.checkpoint,
    });
    if (captured !== null) return captured;
  }
  return {
    topics: baseTopics,
    ...(options.rowsByTopic === undefined
      ? {}
      : { rowsByTopic: options.rowsByTopic }),
    ...(options.checkpoint === undefined
      ? {}
      : { checkpoint: options.checkpoint }),
  };
}

function optionalRowsAndCheckpoint(fanout: ResolvedFanout) {
  const hasRows =
    fanout.rowsByTopic !== undefined &&
    fanout.rowsByTopic.size > 0 &&
    fanout.checkpoint !== undefined;
  return {
    ...(hasRows ? { rowsByTopic: fanout.rowsByTopic } : {}),
    ...(fanout.checkpoint === undefined
      ? {}
      : { checkpoint: fanout.checkpoint }),
  };
}

export async function notifyUserChannels(
  userIds: readonly string[],
  label: string,
  options: NotifyUserChannelsOptions = {}
): Promise<void> {
  const ctx = resolveNotifyContext(options);
  if (ctx === null) return;
  const fanout = await resolveFanout({ userIds, options, ctx });
  if (fanout.topics.length === 0) return;
  const tables = options.tables;
  await notifyChannels({
    pubsub: ctx.pubsub,
    sql: ctx.sql,
    topics: fanout.topics,
    ...(tables !== undefined && tables.length > 0 ? { tables } : {}),
    ...optionalRowsAndCheckpoint(fanout),
    label,
    now: ctx.now,
  });
}
