import { deferredModule } from '@platform/async-shared/deferred';
import { onceItWorked } from '@platform/async-shared/until-it-works';
import type { Topic } from '@platform/pubsub-shared/topic';
import { createSyncEnginePool } from '@platform/sync-engine-client/sync-engine-pool';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { traceBrowserStartup } from './browser-boundaries';
import type {
  AppSyncEngine,
  CreateAppLocalSyncEnginePoolArgs,
} from './create-local-sync-engine';

export type DeviceOnlyTopics = ReturnType<typeof createDeviceOnlyTopics>;

export function createDeviceOnlyTopics() {
  let owners: ReadonlyMap<Topic, string> = new Map();
  let refresh: (() => void) | undefined;
  return {
    has: (topic: Topic, actorId: string) => owners.get(topic) === actorId,
    bind: (next: (() => void) | undefined) => {
      refresh = next;
    },
    replace: (next: ReadonlyMap<Topic, string>) => {
      if (
        next.size === owners.size &&
        [...next].every(([topic, actor]) => owners.get(topic) === actor)
      )
        return;
      owners = next;
      refresh?.();
    },
  };
}

export type AppSyncEnginePool = {
  readonly setDeviceOnlyTopics?: DeviceOnlyTopics['replace'];
  readonly getOrCreate: (
    args: CreateAppLocalSyncEnginePoolArgs
  ) => Promise<AppSyncEngine>;
  readonly mutationRegistry: () => Promise<MutationRegistry>;
  readonly peekReady: (databaseName: string) => AppSyncEngine | null;
  readonly releaseAll: () => Promise<void>;
};

const LOCAL_ENGINE = deferredModule(() => import('./create-local-sync-engine'));

export function createAppSyncEnginePool(options: {
  readonly useAppReplay?: boolean;
  readonly globalKey?: string | undefined;
  readonly loadMutations: () => Promise<MutationRegistry>;
}): AppSyncEnginePool {
  const pool = createSyncEnginePool(
    options.globalKey === undefined ? {} : { globalKey: options.globalKey }
  );
  const deviceOnlyTopics = createDeviceOnlyTopics();
  const loadMutations = onceItWorked(() =>
    traceBrowserStartup('client.boot.registry', options.loadMutations)
  );
  return {
    setDeviceOnlyTopics: deviceOnlyTopics.replace,
    getOrCreate: async (args) => {
      return traceBrowserStartup('client.boot.pool', () =>
        pool.getOrCreate(args.databaseName, async () => {
          const engine = await LOCAL_ENGINE.load();
          deviceOnlyTopics.bind(undefined);
          return engine.createAppLocalSyncEngine({
            ...args,
            deviceOnlyTopics,
            loadMutationRegistry: loadMutations,
            useAppReplay: options.useAppReplay === true,
          });
        })
      );
    },
    mutationRegistry: () => loadMutations(),
    peekReady: (databaseName) => pool.peekReady(databaseName),
    releaseAll: () => {
      deviceOnlyTopics.bind(undefined);
      return pool.releaseAll();
    },
  };
}
