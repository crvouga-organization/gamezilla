import type { Timers } from '@platform/clock-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { createObjectStoreBlobStore } from '@platform/sync-engine-server/object-store-blob-store';
import { withOperationObjects } from '@platform/sync-engine-server/operation-objects';
import { operationNotifier } from '@platform/sync-engine-server/operation-query-runner';
import { createOperationWorker } from '@platform/sync-engine-server/operation-worker';
import type {
  MutationAuthorize,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';

const INLINE_OPERATION_BUDGET_MS = 2_000;

type OperationRunDueOptions = {
  readonly maintenance?: boolean;
};

export type OperationHost = {
  readonly runDue: (
    db: SqlClient,
    objects: ObjectStore,
    options?: OperationRunDueOptions
  ) => Promise<number>;
  readonly runWithinBudget: (
    db: SqlClient,
    objects: ObjectStore
  ) => Promise<void>;
};

export type OperationHostDeps = {
  readonly mutations: MutationRegistry;
  readonly executors: MutationExecutorRegistry;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly timers: Timers;
  readonly authorize: MutationAuthorize;
  readonly pubsub: () => PubSub | null;
};

export function createOperationHost(deps: OperationHostDeps): OperationHost {
  const runDue = (
    db: SqlClient,
    objects: ObjectStore,
    options?: OperationRunDueOptions
  ): Promise<number> =>
    withOperationObjects(objects, async () => {
      const worker = createOperationWorker({
        db,
        mutations: deps.mutations,
        executors: deps.executors,
        now: deps.now,
        createId: deps.createId,
        timers: deps.timers,
        workerId: deps.createId(),
        blobs: createObjectStoreBlobStore(objects),
        authorize: deps.authorize,
        notify: operationNotifier({
          pubsub: deps.pubsub(),
          db,
          now: deps.now,
        }),
      });
      return (await worker.runDue(options)).processed;
    });
  return {
    runDue,
    runWithinBudget: (db, objects) =>
      new Promise<void>((resolve) => {
        const handle = deps.timers.setTimeout(
          resolve,
          INLINE_OPERATION_BUDGET_MS
        );
        runDue(db, objects).then(
          () => {
            deps.timers.clearTimeout(handle);
            resolve();
          },
          () => {
            deps.timers.clearTimeout(handle);
            resolve();
          }
        );
      }),
  };
}
