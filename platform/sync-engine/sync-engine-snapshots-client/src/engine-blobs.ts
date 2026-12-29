import { deferredModule } from '@platform/async-shared/deferred';
import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { BlobPut } from './blob-put';

const UPLOADS = deferredModule(() => import('./blob-runtime'));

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

export function createEngineBlobs(
  deps: EngineBlobDeps,
  download = UPLOADS.load
): EngineBlobRuntime {
  let runtime: EngineBlobRuntime | null = null;
  let isWanted = false;
  const open = async (): Promise<EngineBlobRuntime> => {
    const { createBlobRuntime } = await download();
    const opened = runtime ?? createBlobRuntime(deps);
    runtime = opened;
    return opened;
  };
  const start = (): void => {
    isWanted = true;
    void open()
      .then((opened) => {
        if (isWanted) opened.start();
      })
      .catch(deps.onError);
  };
  return {
    api: {
      put: async (source, options) => (await open()).api.put(source, options),
    },
    start,
    stop: async () => {
      isWanted = false;
      await runtime?.stop();
    },
    wake: () => {
      if (runtime !== null) runtime.wake();
      else if (isWanted) start();
    },
    release: async (mutationIds) => (await open()).release(mutationIds),
    markInterrupted: async (mutationIds) => {
      const opened = await open().catch(deps.onError);
      await opened?.markInterrupted(mutationIds);
    },
  };
}
