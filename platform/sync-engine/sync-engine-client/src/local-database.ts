import { deferredModule } from '@platform/async-shared/deferred';
import { isSqliteClosedError } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import type { EngineBlobRuntime } from '@platform/sync-engine-snapshots-client/engine-blobs';
import {
  getLocalSchemaTargetVersion,
  SCHEMA_EPOCH,
} from '@platform/sync-engine-snapshots-client/local-schema-version';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { withdrawPendingMutations } from './cancel-unaccepted-mutation';
import type { ResolvedLocalSyncEngineOptions } from './framework-options';
import { tryMergeProgram } from './merge-preparation';
import type { ClearLocalDataReason } from './sync-engine-port';

const LOCAL_MIGRATION = deferredModule(() => import('./local-schema-migrate'));

async function runOnOwner(
  options: ResolvedLocalSyncEngineOptions,
  bus: TableChangeBus,
  action: 'migrate' | 'clear'
): Promise<boolean> {
  if (
    !options.localSchema.ownerProgram ||
    options.onLocalMigratePhase ||
    (options.schemaEpoch ?? SCHEMA_EPOCH) !== SCHEMA_EPOCH
  )
    return false;
  const outcome = await tryMergeProgram(
    {
      db: options.db,
      bus,
      env: options.getMutationEnv(),
      clientId: options.getClientId(),
    },
    { kind: 'schema', action, targetVersion: getLocalSchemaTargetVersion() }
  );
  return outcome === 'applied';
}

export async function initializeLocalSchema(
  options: ResolvedLocalSyncEngineOptions,
  bus: TableChangeBus
): Promise<boolean> {
  if (await runOnOwner(options, bus, 'migrate')) return false;
  const { migrateLocalSchema } = await LOCAL_MIGRATION.load();
  return migrateLocalSchema(options.db, options.localSchema, options);
}

type StoredEngine = {
  readonly bus: TableChangeBus;
  readonly options: ResolvedLocalSyncEngineOptions;
  readonly blobs: Pick<EngineBlobRuntime, 'release'>;
};

async function withdrawUploads(engine: StoredEngine): Promise<void> {
  const { db, getClientId, now } = engine.options;
  const at = new Date(now()).toISOString();
  await engine.blobs.release(
    await withdrawPendingMutations(db, getClientId(), at)
  );
}

export async function emptyLocalCache(
  engine: StoredEngine,
  reason: ClearLocalDataReason
): Promise<'closed' | 'replayed' | 'cleared'> {
  const { db, localSchema } = engine.options;
  try {
    if (reason === 'signed-out') await withdrawUploads(engine);
    if (await runOnOwner(engine.options, engine.bus, 'clear'))
      return 'replayed';
    const { clearLocalCacheAtOnce } = await LOCAL_MIGRATION.load();
    await clearLocalCacheAtOnce(db, localSchema);
    return 'cleared';
  } catch (error) {
    if (isSqliteClosedError(error)) return 'closed';
    throw error;
  }
}

export function mergeDeps(state: {
  readonly options: ResolvedLocalSyncEngineOptions;
  readonly bus: TableChangeBus;
}) {
  return {
    db: state.options.db,
    registry: state.options.mutationRegistry,
    env: state.options.getMutationEnv(),
    bus: state.bus,
    clientId: state.options.getClientId(),
  };
}
