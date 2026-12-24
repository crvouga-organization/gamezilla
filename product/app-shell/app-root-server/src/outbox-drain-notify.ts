import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { accountMutationEnv } from '@product/auth-shared/account-mutation-env';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import type { Clock } from '@platform/clock-shared/types';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { DrainOutboxDeps } from '@platform/outbox-shared/drain';
import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  isPostgresTransactionBatched,
  withPostgresTransactionBatching,
} from '@platform/sql-client-postgres-server/batch-postgres-tx';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import {
  type TopicMap,
  topicMapCtxFromEnv,
} from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { outboxNotificationPlan } from './outbox-notification-plan';
import { topicMapForRegistry } from './outbox-registry';

export type PublishQueue = {
  readonly later: (publish: () => Promise<void>) => void;
  readonly sent: () => Promise<void>;
};

export function optionalDrainBounds(
  args: {
    readonly limit?: number;
    readonly causationIds?: readonly string[];
    readonly reconcileSinceMs?: number;
  },
  eventIds: readonly string[] | undefined
): Pick<
  DrainOutboxDeps,
  'limit' | 'eventIds' | 'causationIds' | 'reconcileSinceMs'
> {
  return {
    ...(args.limit === undefined ? {} : { limit: args.limit }),
    ...(eventIds === undefined ? {} : { eventIds }),
    ...(args.causationIds === undefined
      ? {}
      : { causationIds: args.causationIds }),
    ...(args.reconcileSinceMs === undefined
      ? {}
      : { reconcileSinceMs: args.reconcileSinceMs }),
  };
}

export function wrapConsumerTxWith(
  args: { readonly clock: Clock; readonly createId: CreateId },
  onWrap: (wrapped: ReturnType<typeof wrapMutationDb>) => void
): NonNullable<DrainOutboxDeps['wrapConsumerTx']> {
  return (tx, consumer) => {
    const batched = withPostgresTransactionBatching(tx, {
      inTransaction: true,
    });
    const wrapped = wrapMutationDb(batched, accountMutationEnv('', args), {
      hardDeletable: new Set(consumer.erases ?? []),
    });
    onWrap(wrapped);
    return wrapped.tx;
  };
}

export async function settleDrainWithPostCommits(
  run: () => Promise<number>,
  settle: () => readonly Promise<unknown>[]
): Promise<number> {
  let result = 0;
  let drainError: { readonly value: unknown } | undefined;
  let postCommitError: { readonly value: unknown } | undefined;
  try {
    result = await run();
  } catch (error: unknown) {
    drainError = { value: error };
  } finally {
    const settled = await Promise.allSettled(settle());
    const rejected = settled.find((item) => item.status === 'rejected');
    if (rejected?.status === 'rejected') {
      postCommitError = { value: rejected.reason };
    }
  }
  if (drainError !== undefined) throw drainError.value;
  if (postCommitError !== undefined) throw postCommitError.value;
  return result;
}

export function orderedPublishes(): PublishQueue {
  let tail = Promise.resolve();
  return {
    later: (publish) => {
      tail = tail.then(publish);
    },
    sent: () => tail,
  };
}

type NotifyArgs = {
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly pubsub?: PubSub | null;
  readonly topicMap?: TopicMap;
  readonly nextCheckpoint?: () => string;
};

function resolveDrainPubSub(args: Pick<NotifyArgs, 'pubsub'>): PubSub | null {
  if (args.pubsub !== undefined) return args.pubsub;
  const store = apiRequestAsyncLocalStorage.getStore();
  if (store?.pubsub !== undefined) return store.pubsub;
  return store === undefined ? null : (serverPubSub() ?? null);
}

export async function notifyCommittedPass(
  args: NotifyArgs,
  consumers: OutboxConsumerRegistry,
  captures: readonly ReturnType<typeof wrapMutationDb>[],
  {
    notifyUserIds,
    publishLater,
  }: {
    readonly notifyUserIds: readonly string[];
    readonly publishLater: PublishQueue['later'];
  }
): Promise<void> {
  const plan = await outboxNotificationPlan({
    topicMap: args.topicMap ?? topicMapForRegistry(consumers),
    captures: captures.map((capture) => capture.getCapture()),
    notifyUserIds,
    db: isPostgresTransactionBatched(args.db)
      ? args.db
      : withPostgresReadBatching(args.db, { lanes: 1 }),
    ctx: topicMapCtxFromEnv(
      accountMutationEnv(notifyUserIds[0] ?? 'system', args)
    ),
  });
  if (plan.topics.length === 0) return;
  const pubsub = resolveDrainPubSub(args);
  if (pubsub === null) return;
  await notifyChannels({
    pubsub,
    sql: args.db,
    topics: plan.topics,
    ...(plan.rowsByTopic === undefined || args.nextCheckpoint === undefined
      ? {}
      : { rowsByTopic: plan.rowsByTopic }),
    ...(args.nextCheckpoint === undefined
      ? {}
      : { checkpoint: args.nextCheckpoint() }),
    tables: [
      ...new Set(captures.flatMap((capture) => capture.getCapture().tables)),
    ].sort(),
    label: 'outbox-drain',
    now: args.clock.now,
    publishLater,
  });
}
