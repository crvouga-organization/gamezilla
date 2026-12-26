import { deferredModule } from '@platform/async-shared/deferred';
import { createSyncEnginePool } from '@platform/sync-engine-client/sync-engine-pool';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { traceBrowserStartup } from './browser-boundaries';
import type { CreateAppLocalSyncEnginePoolArgs } from './create-local-sync-engine';

export type AppSyncEnginePool = {
  readonly getOrCreate: (
    args: CreateAppLocalSyncEnginePoolArgs
  ) => Promise<SyncEngine>;
  readonly mutationRegistry: () => Promise<MutationRegistry>;
  readonly peekReady: (databaseName: string) => SyncEngine | null;
  readonly releaseAll: () => Promise<void>;
};

const LOCAL_ENGINE = deferredModule(() => import('./create-local-sync-engine'));

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load();
    return pending;
  };
}

export function createAppSyncEnginePool(options: {
  readonly useAppReplay?: boolean;
  readonly globalKey?: string | undefined;
  readonly loadMutations: () => Promise<MutationRegistry>;
}): AppSyncEnginePool {
  const pool = createSyncEnginePool(
    options.globalKey === undefined ? {} : { globalKey: options.globalKey }
  );
  const loadMutations = once(() =>
    traceBrowserStartup('client.boot.registry', options.loadMutations)
  );
  return {
    getOrCreate: async (args) => {
      return traceBrowserStartup('client.boot.pool', () =>
        pool.getOrCreate(args.databaseName, async () => {
          const engine = await LOCAL_ENGINE.load();
          return engine.createAppLocalSyncEngine({
            ...args,
            loadMutationRegistry: loadMutations,
            useAppReplay: options.useAppReplay === true,
          });
        })
      );
    },
    mutationRegistry: () => loadMutations(),
    peekReady: (databaseName) => pool.peekReady(databaseName),
    releaseAll: () => pool.releaseAll(),
  };
}
