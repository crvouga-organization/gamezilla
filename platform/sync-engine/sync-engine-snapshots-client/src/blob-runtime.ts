import { blobRefusal } from '@platform/sync-engine-shared/failures';
import { SYNC_ENGINE_STAGED_MUTATION_BLOBS } from '@platform/sync-engine-shared/tables';
import { markMutationBlobsInterrupted } from './blob-interruption';
import { BLOB_PROGRESS_TABLES, STAGED_BLOB_TABLES } from './blob-progress';
import { createBlobPut } from './blob-put';
import { releaseMutationBlobs } from './blob-release';
import { createBlobUploader } from './blob-uploader';
import type { EngineBlobDeps, EngineBlobRuntime } from './engine-blobs';

export function createBlobRuntime(deps: EngineBlobDeps): EngineBlobRuntime {
  const changed = (): void => deps.bus.emit(BLOB_PROGRESS_TABLES);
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
