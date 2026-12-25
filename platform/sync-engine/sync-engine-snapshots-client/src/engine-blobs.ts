import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { blobRefusal } from '@platform/sync-engine-shared/failures';
import {
  SYNC_ENGINE_STAGED_BLOB_CHUNKS,
  SYNC_ENGINE_STAGED_BLOBS,
  SYNC_ENGINE_STAGED_MUTATION_BLOBS,
} from '@platform/sync-engine-shared/tables';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { markMutationBlobsInterrupted } from './blob-interruption';
import type { BlobPut } from './blob-put';
import { createBlobPut } from './blob-put';
import { releaseMutationBlobs } from './blob-release';
import { createBlobUploader } from './blob-uploader';

export type EngineBlobs = {
  readonly put: BlobPut;
};

export type EngineBlobRuntime = {
  readonly api: EngineBlobs;
  readonly start: () => void;
  readonly stop: () => Promise<void>;
  readonly wake: () => void;
  readonly release: (mutationIds: readonly string[]) => Promise<void>;
  readonly markInterrupted: (mutationIds: readonly string[]) => Promise<void>;
};

export type EngineBlobDeps = {
  readonly db: SqlClient;
  readonly transport: BlobTransport | undefined;
  readonly bus: {
    readonly emit: (tables: readonly string[]) => void;
    readonly subscribe: (
      listener: (tables: ReadonlySet<string>) => void
    ) => () => void;
  };
  readonly uploadQueue: {
    readonly wake: () => void;
    readonly rejectLocally: (
      mutationIds: readonly string[],
      refusal: { readonly code: string; readonly message: string }
    ) => Promise<void>;
  };
  readonly timers: Timers;
  readonly now: () => number;
  readonly random?: (() => number) | undefined;
  readonly createId: CreateId;
  readonly lifecycle?: AppLifecycle | undefined;
  readonly onError: (error: unknown) => void;
};

const PROGRESS_TABLES = [
  SYNC_ENGINE_STAGED_BLOBS,
  SYNC_ENGINE_STAGED_BLOB_CHUNKS,
] as const;

export const STAGED_BLOB_TABLES = [
  ...PROGRESS_TABLES,
  SYNC_ENGINE_STAGED_MUTATION_BLOBS,
] as const;

export function createEngineBlobs(deps: EngineBlobDeps): EngineBlobRuntime {
  const changed = (): void => deps.bus.emit(PROGRESS_TABLES);
  const uploader =
    deps.transport === undefined
      ? null
      : createBlobUploader({
          db: deps.db,
          transport: deps.transport,
          timers: deps.timers,
          now: deps.now,
          random: deps.random ?? (() => 0),
          lifecycle: deps.lifecycle,
          changed,
          onReady: () => deps.uploadQueue.wake(),
          onFailed: (ids, code) =>
            deps.uploadQueue.rejectLocally(ids, blobRefusal(code)),
          onError: deps.onError,
        });
  deps.bus.subscribe((tables) => {
    if (tables.has(SYNC_ENGINE_STAGED_MUTATION_BLOBS)) uploader?.wake();
  });
  return {
    api: {
      put: createBlobPut({
        db: deps.db,
        createId: deps.createId,
        now: deps.now,
        onStaged: changed,
      }),
    },
    start: () => uploader?.start(),
    stop: async () => {
      await uploader?.stop();
    },
    wake: () => uploader?.wake(),
    release: async (mutationIds) => {
      await releaseMutationBlobs(deps.db, mutationIds);
      deps.bus.emit(STAGED_BLOB_TABLES);
    },
    markInterrupted: async (mutationIds) => {
      await markMutationBlobsInterrupted(deps.db, mutationIds, deps.now());
      changed();
    },
  };
}
