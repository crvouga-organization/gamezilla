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
import { reapplyPendingAfterWipe } from './merge';
import { tryMergeProgram } from './merge-preparation';
import type {
  ClearLocalDataOptions,
  ClearLocalDataReason,
} from './sync-engine-port';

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

function signOutOwner(
  options: ResolvedLocalSyncEngineOptions,
  { owner, signal }: ClearLocalDataOptions,
  stillAttached: () => boolean
) {
  const clientId = owner?.clientId ?? options.getClientId();
  const accountId = owner?.accountId ?? options.getMutationEnv().accountId;
  const current = () =>
    stillAttached() &&
    (owner?.isCurrent() ?? true) &&
    options.getClientId() === clientId &&
    options.getMutationEnv().accountId === accountId;
  const check = () => {
    signal?.throwIfAborted();
    if (!current()) throw new Error('Sign-in changed during discard');
  };
  return { clientId, current, check, signal, reviewed: owner?.reviewed };
}

type Withdrawal = ReturnType<typeof signOutOwner>;

type Connection = {
  readonly connected: boolean;
  readonly disconnectGeneration: number;
};

export function connectionAttempt(
  state: Connection,
  clear: ReturnType<typeof prepareLocalClear> | undefined,
  stop: (signal?: AbortSignal) => Promise<void>
) {
  const generation = state.disconnectGeneration;
  const active = () =>
    state.connected && state.disconnectGeneration === generation;
  return {
    current: () => active() && (clear?.canResume() ?? true),
    stop: () => (active() ? stop(clear?.signal) : undefined),
  };
}

export function prepareLocalClear(
  engine: StoredEngine & Connection,
  request: ClearLocalDataOptions
) {
  const reason = request.reason ?? 'cache';
  const { connected, disconnectGeneration } = engine;
  const attached = () => engine.disconnectGeneration === disconnectGeneration;
  const owner =
    reason === 'signed-out'
      ? signOutOwner(engine.options, request, attached)
      : undefined;
  owner?.check();
  return {
    signal: owner?.signal,
    canResume: () => connected && (owner?.current() ?? attached()),
    clear: () => {
      if (reason === 'replaced') return attached() ? 'replaced' : 'closed';
      return emptyLocalCache(engine, reason, owner);
    },
  } as const;
}

async function withdrawUploads(
  engine: StoredEngine,
  owner: Withdrawal
): Promise<void> {
  const { db, now } = engine.options;
  owner.check();
  const at = new Date(now()).toISOString();
  await engine.blobs.release(
    await withdrawPendingMutations(db, owner.clientId, at, owner)
  );
  owner.check();
}

export async function emptyLocalCache(
  engine: StoredEngine,
  reason: ClearLocalDataReason,
  owner?: Withdrawal
): Promise<'closed' | 'replayed' | 'cleared'> {
  const { db, localSchema } = engine.options;
  try {
    if (reason === 'signed-out')
      await withdrawUploads(
        engine,
        owner ?? signOutOwner(engine.options, {}, () => true)
      );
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

export async function replayAfterClear(
  engine: StoredEngine,
  cleared: 'replaced' | 'replayed' | 'cleared'
): Promise<void> {
  engine.bus.emit([
    ...engine.options.localSchema.cacheTableNames,
    'sync_engine_scope_meta',
    'sync_engine_write_rejections',
  ]);
  if (cleared !== 'replayed')
    await reapplyPendingAfterWipe(
      mergeDeps(engine),
      cleared === 'replaced' ? 'all' : 'marked'
    );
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
