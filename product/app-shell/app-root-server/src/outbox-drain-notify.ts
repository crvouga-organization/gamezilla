import type { Clock } from '@platform/clock-shared/types';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { DrainOutboxDeps } from '@platform/outbox-shared/drain';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  getPostgresTableColumns,
  withPostgresTransactionBatching,
} from '@platform/sql-client-postgres-server/batch-postgres-tx';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import { publishPushMessages } from '@platform/sync-engine-server/notify-channels';
import type { RaisedNumbers } from '@platform/sync-engine-server/numbered-transaction';
import type { TopicChanges } from '@platform/sync-engine-shared/owner-changes';
import {
  type TopicMap,
  topicMapCtxFromEnv,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { accountMutationEnv } from '@product/auth-shared/account-mutation-env';
import { outboxNotificationPlan } from './outbox-notification-plan';
import { topicMapForRegistry } from './outbox-registry';

export function withComposedTopicMap<
  T extends { readonly topicMap?: TopicMap },
>(args: T, consumers: OutboxConsumerRegistry): T {
  const topicMap = args.topicMap ?? topicMapForRegistry(consumers);
  return topicMap === undefined ? args : { ...args, topicMap };
}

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

export type CapturedTransaction = Pick<
  ReturnType<typeof wrapMutationDb>,
  'getCapture'
> & { readonly transaction: SqlTx };

export function wrapConsumerTxWith(
  args: {
    readonly db?: object;
    readonly clock: Clock;
    readonly createId: CreateId;
    readonly topicMap?: TopicMap | undefined;
  },
  onWrap: (captured: CapturedTransaction) => void
): NonNullable<DrainOutboxDeps['wrapConsumerTx']> {
  const tableColumns =
    args.db === undefined ? undefined : getPostgresTableColumns(args.db);
  return (tx, consumer) => {
    const batched = withPostgresTransactionBatching(tx, {
      inTransaction: true,
      ...(tableColumns === undefined ? {} : { tableColumns }),
    });
    const topicMap = args.topicMap;
    const wrapped = wrapMutationDb(batched, accountMutationEnv('', args), {
      hardDeletable: new Set(consumer.erases ?? []),
      ...(topicMap === undefined
        ? {}
        : { skipReturningForRun: (table) => topicMap[table] === undefined }),
    });
    onWrap({ getCapture: wrapped.getCapture, transaction: batched });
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
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly pubsub?: PubSub | null;
  readonly topicMap?: TopicMap;
  readonly nextCheckpoint?: () => string;
};

export function drainPubSub(args: Pick<NotifyArgs, 'pubsub'>): PubSub | null {
  if (args.pubsub !== undefined) return args.pubsub;
  const store = apiRequestAsyncLocalStorage.getStore();
  if (store?.pubsub !== undefined) return store.pubsub;
  return store === undefined ? null : (serverPubSub() ?? null);
}

export type RaisedChanges = {
  readonly numbers: RaisedNumbers;
  readonly tables: readonly string[];
  readonly tablesByTopic?: TopicChanges;
  readonly rowsByTopic?: ReadonlyMap<
    Topic,
    Readonly<Record<string, readonly QueryRow[]>>
  >;
};

export async function raiseDeliveredChanges(
  args: Pick<NotifyArgs, 'clock' | 'createId' | 'topicMap'>,
  consumers: OutboxConsumerRegistry,
  delivery: {
    readonly transaction: SqlTx;
    readonly capture: WriteCaptureSnapshot;
    readonly notifyUserIds: readonly string[];
    readonly onBeforeFinalWrite?: (() => void) | undefined;
  }
): Promise<RaisedChanges> {
  const { transaction, capture, notifyUserIds } = delivery;
  const plan = await outboxNotificationPlan({
    topicMap: args.topicMap ?? topicMapForRegistry(consumers),
    captures: [capture],
    notifyUserIds,
    db: transaction,
    ctx: topicMapCtxFromEnv(
      accountMutationEnv(notifyUserIds[0] ?? 'system', args)
    ),
  });
  delivery.onBeforeFinalWrite?.();
  return {
    numbers: await allocateTopicPushSeqs(
      transaction,
      plan.changes,
      args.clock.now
    ),
    tables: capture.tables,
    tablesByTopic: plan.changes,
    ...(plan.rowsByTopic === undefined
      ? {}
      : { rowsByTopic: plan.rowsByTopic }),
  };
}

export function publishRaisedChanges(
  args: Pick<NotifyArgs, 'pubsub' | 'nextCheckpoint'>,
  raised: RaisedChanges,
  publishLater: PublishQueue['later']
): void {
  const pubsub = drainPubSub(args);
  if (pubsub === null || raised.numbers.size === 0) return;
  const { nextCheckpoint } = args;
  const fresh =
    nextCheckpoint === undefined
      ? {}
      : {
          checkpoint: nextCheckpoint(),
          ...(raised.rowsByTopic === undefined
            ? {}
            : { rowsByTopic: raised.rowsByTopic }),
        };
  publishLater(() =>
    publishPushMessages({
      pubsub,
      pushSeqs: raised.numbers,
      tables: raised.tables,
      ...(raised.tablesByTopic === undefined
        ? {}
        : { tablesByTopic: raised.tablesByTopic }),
      ...fresh,
      label: 'outbox-drain',
    })
  );
}
