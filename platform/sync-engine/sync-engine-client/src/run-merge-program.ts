import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type {
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import {
  type EntityTables,
  isPackedTables,
  unpackTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import { LOCAL_WRITE_CAPTURE } from './framework-options';
import {
  clearLocalCache,
  getLocalSchemaTargetVersion,
  type LocalDomainSchema,
  migrateLocalSchema,
} from './local-schema-migrate';
import {
  applyFullMerge,
  applyRowImages,
  denyScope,
  reapplyPendingAfterWipe,
} from './merge';
import {
  type MergeProgramInput,
  type MergeTablesPrepareInput,
} from './merge-preparation';
import { bindTxToDb, invalidateTableColumnsCache } from './merge-upsert';
import {
  invalidateOptimisticPeerCache,
  isOptimisticPeerCacheKnownEmpty,
} from './optimistic-peer-rows';
import {
  applyResultSnapshotTx,
  markWorkerTransactionDb,
  SNAPSHOT_TABLES,
} from './result-merge';
import { createTableChangeBus } from './table-change-bus';

type ReplayContext = {
  readonly registry: MutationRegistry;
  readonly services: Pick<MutationEnv, 'turnGames' | 'contentRules'>;
};

type ReplayLoader = (gamesLoaded: boolean) => Promise<ReplayContext>;

type CachedReplaySlot = {
  resolved: ReplayContext | null;
  pending: Promise<ReplayContext> | null;
};

const MAX_PREPARED_TABLES = 16;
const preparedTablesByLoader = new WeakMap<
  ReplayLoader,
  Map<string, EntityTables>
>();
const replayCaches = new WeakMap<
  ReplayLoader,
  Map<boolean, CachedReplaySlot>
>();

function preparedMapFor(load: ReplayLoader): Map<string, EntityTables> {
  let map = preparedTablesByLoader.get(load);
  if (map === undefined) {
    map = new Map();
    preparedTablesByLoader.set(load, map);
  }
  return map;
}

function rememberPreparedTables(
  load: ReplayLoader,
  id: string,
  tables: EntityTables
): void {
  const cache = preparedMapFor(load);
  cache.delete(id);
  if (cache.size >= MAX_PREPARED_TABLES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, tables);
}

function takePreparedTables(
  load: ReplayLoader,
  id: string
): EntityTables | undefined {
  const cache = preparedTablesByLoader.get(load);
  const tables = cache?.get(id);
  if (tables !== undefined) cache?.delete(id);
  return tables;
}

function peekPreparedTables(
  load: ReplayLoader,
  id: string
): EntityTables | undefined {
  return preparedTablesByLoader.get(load)?.get(id);
}

function replaySlotFor(
  load: ReplayLoader,
  gamesLoaded: boolean
): CachedReplaySlot {
  let byFlag = replayCaches.get(load);
  if (byFlag === undefined) {
    byFlag = new Map();
    replayCaches.set(load, byFlag);
  }
  if (!gamesLoaded) {
    const full = byFlag.get(true);
    if (full?.resolved !== null && full?.resolved !== undefined) return full;
  }
  let slot = byFlag.get(gamesLoaded);
  if (slot === undefined) {
    slot = { resolved: null, pending: null };
    byFlag.set(gamesLoaded, slot);
  }
  return slot;
}

function loadCachedReplay(
  load: ReplayLoader,
  gamesLoaded: boolean
): Promise<ReplayContext> {
  const slot = replaySlotFor(load, gamesLoaded);
  if (slot.resolved !== null) return Promise.resolve(slot.resolved);
  if (slot.pending === null) {
    const request = load(gamesLoaded).then(
      (context) => {
        const normalized: ReplayContext = {
          registry: withFrameworkMutations(context.registry),
          services: context.services,
        };
        slot.resolved = normalized;
        return normalized;
      },
      (error: unknown) => {
        if (slot.pending === request) slot.pending = null;
        throw error;
      }
    );
    slot.pending = request;
  }
  return slot.pending;
}

export async function prepareMergeReplay(
  load: ReplayLoader,
  gamesLoaded: boolean
): Promise<void> {
  await Promise.all([
    LOCAL_WRITE_CAPTURE.load(),
    loadCachedReplay(load, gamesLoaded),
  ]);
}

export async function prepareMergeTables(
  load: ReplayLoader,
  input: MergeTablesPrepareInput
): Promise<void> {
  assert.nonEmptyString(input.prepareId, 'Merge prepare id required');
  if (!isPackedTables(input.tables)) return;
  const unpacked = await unpackTables(input.tables, input);
  rememberPreparedTables(load, input.prepareId, unpacked);
}

function transactionView(tx: SqlClient): SqlClient {
  const runBatch = tx.runBatch;
  const view: SqlClient = {
    connect: async () => {},
    disconnect: async () => {},
    prepare: (q) => tx.prepare(q),
    run: (q) => tx.run(q),
    query: (q) => tx.query(q),
    ...(runBatch === undefined
      ? {}
      : { runBatch: (statements) => runBatch.call(tx, statements) }),
    transaction: async (fn) => fn(view),
  };
  bindTxToDb(view, tx);
  markWorkerTransactionDb(view);
  return view;
}

async function runResult(
  tx: SqlClient,
  work: Extract<MergeProgramInput['work'], { kind: 'result' }>,
  now: () => Date
) {
  const evicted = await applyResultSnapshotTx(
    tx,
    {
      ...work.input,
      isCurrent: () => true,
      pinned: () => new Set(work.pinned),
    },
    now
  );
  return {
    outcome: evicted === undefined ? 'stale' : 'applied',
    rebased: false,
    changed: SNAPSHOT_TABLES,
    peerEmpty: false,
    evicted,
  };
}

function mergeReply(
  db: SqlClient,
  changed: ReadonlySet<string>,
  outcome: 'applied' | 'stale',
  rebased: boolean
) {
  return {
    outcome,
    rebased,
    changed: [...changed],
    peerEmpty: isOptimisticPeerCacheKnownEmpty(db),
  };
}

function registrySourceFor(
  load: ReplayLoader,
  gamesLoaded: boolean,
  env: MutationEnv
) {
  const cachedReplay = replaySlotFor(load, gamesLoaded).resolved;
  if (cachedReplay !== null) {
    Object.assign(env, cachedReplay.services);
    return cachedReplay.registry;
  }
  return async () => {
    const context = await loadCachedReplay(load, gamesLoaded);
    Object.assign(env, context.services);
    return context.registry;
  };
}

async function executeMergeWork(args: {
  readonly deps: Parameters<typeof applyFullMerge>[0];
  readonly input: MergeProgramInput;
  readonly load: ReplayLoader;
  readonly onRebased: () => void;
}): Promise<'applied' | 'stale'> {
  const { deps, input, load, onRebased } = args;
  const { work } = input;
  switch (work.kind) {
    case 'full': {
      const prepared =
        input.prepareId === undefined
          ? undefined
          : work.input.mergePhase === 'apply'
            ? peekPreparedTables(load, input.prepareId)
            : takePreparedTables(load, input.prepareId);
      return applyFullMerge(deps, {
        ...work.input,
        ...(prepared !== undefined ? { tables: prepared } : {}),
        onRebasedPending: onRebased,
      });
    }
    case 'images':
      return applyRowImages(deps, work.tables, work.push);
    case 'wipe':
      await reapplyPendingAfterWipe(deps, work.replay);
      return 'applied';
    default:
      throw new Error('Unknown merge program');
  }
}

export async function runMergeProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  createId: () => string,
  load: ReplayLoader
) {
  assert.string(input.identity.deviceId, 'Merge program requires a device id');
  invalidateOptimisticPeerCache(tx);
  const db = transactionView(tx);
  const bus = createTableChangeBus();
  const changed = new Set<string>();
  bus.subscribe((tables) => {
    for (const table of tables) changed.add(table);
  });
  const env: MutationEnv = {
    ...input.identity,
    now: () => new Date(input.nowIso),
    createId,
  };
  if (input.work.kind === 'result') return runResult(db, input.work, env.now);
  if (input.work.kind === 'deny') {
    await denyScope({ db, bus, env }, input.work.args);
    return mergeReply(db, changed, 'applied', false);
  }
  assert.nonEmptyString(input.clientId, 'Replay requires a client id');
  const deps = {
    db,
    bus,
    registry: registrySourceFor(load, input.gamesLoaded, env),
    env,
    clientId: input.clientId,
  };
  let rebased = false;
  const outcome = await executeMergeWork({
    deps,
    input,
    load,
    onRebased: () => {
      rebased = true;
    },
  });
  return mergeReply(db, changed, outcome, rebased);
}

export async function runLocalSchemaProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  schema: LocalDomainSchema,
  replay: (
    tx: SqlClient,
    input: MergeProgramInput
  ) => Promise<ProgramResult | null>
) {
  const { work } = input;
  assert.ok(
    work.kind === 'schema' &&
      (work.action === 'migrate' || work.action === 'clear') &&
      work.targetVersion === getLocalSchemaTargetVersion(),
    'Invalid local schema program request'
  );
  assert.nonEmptyString(input.clientId, 'Local schema requires a client id');
  const db = transactionView(tx);
  if (work.action === 'clear') await clearLocalCache(db, schema);
  const needsReplay =
    work.action === 'clear' || (await migrateLocalSchema(db, schema));
  invalidateTableColumnsCache(tx);
  invalidateOptimisticPeerCache(tx);
  const result = needsReplay
    ? await replay(tx, { ...input, work: { kind: 'wipe', replay: 'marked' } })
    : { outcome: 'applied', rebased: false, peerEmpty: false, changed: [] };
  assert.defined(result, 'Local schema replay must complete before commit');
  return { ...result, action: work.action, targetVersion: work.targetVersion };
}
