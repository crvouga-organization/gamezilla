import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  MAX_SQLITE_VARS,
  type MergeBatch,
  type MergeGroup,
  mergePlan,
} from '@platform/sync-engine-wire-client/merge-plan';
import type { EntityTables } from '@platform/sync-engine-wire-client/query-wire-response';
import type {
  denyScope,
  MergeApplierDeps,
  MergeFullInput,
  ResultMergeInput,
} from './merge';
import {
  invalidateTableColumnsCache,
  prefetchTableColumns,
} from './merge-upsert';
import {
  invalidateOptimisticPeerCache,
  peerEmptyProbe,
} from './optimistic-peer-rows';
import type { RowPush } from './scope-progress';

const BULK_ROWS = 512;
type Planner = ActorRef<MergeBatch, MergeGroup[]>;
const planners = new WeakMap<SqlClient, Planner>();

export function stopMergePreparation(db: SqlClient) {
  planners.get(db)?.stop();
  planners.delete(db);
}

type Prepared = {
  readonly columns: readonly string[];
  readonly groups: MergeGroup[];
};
export type PreparedTables = ReadonlyMap<string, Prepared>;

function matchesPlan(
  groups: readonly MergeGroup[],
  columns: readonly string[],
  expected: number
): boolean {
  let count = 0;
  for (const { cols, chunks } of groups) {
    if (!cols.includes('id') || !cols.every((name) => columns.includes(name)))
      return false;
    for (const chunk of chunks) {
      if (
        !chunk.length ||
        chunk.length > MAX_SQLITE_VARS ||
        chunk.length % cols.length !== 0
      )
        return false;
      count += chunk.length / cols.length;
    }
  }
  return count === expected;
}

export async function prepareBulkMerge(
  db: SqlClient,
  tables: EntityTables,
  now: () => Date
): Promise<PreparedTables | undefined> {
  const large = Object.keys(tables).filter(
    (name) => (tables[name]?.length ?? 0) >= BULK_ROWS
  );
  if (!large.length) return;
  try {
    const planner = planners.get(db) ?? openRemoteActor(mergePlan);
    if (!planner) return;
    planners.set(db, planner);
    const columns = await prefetchTableColumns(db, large);
    const prepared = new Map<string, Prepared>();
    for (const table of large) {
      const localCols = columns.get(table);
      const rows = tables[table];
      if (!localCols?.length || !rows) continue;
      const groups = await planner.ask({
        table,
        rows,
        localCols,
        nowIso: now().toISOString(),
        skipInvalidIds: false,
      });
      if (!matchesPlan(groups, localCols, rows.length))
        throw new Error('Invalid merge plan');
      prepared.set(table, { columns: localCols, groups });
    }
    return prepared;
  } catch {
    stopMergePreparation(db);
    return undefined;
  }
}

type MergeGate = { chain: Promise<void> };
const mergeGates = new WeakMap<object, MergeGate>();

export function mergeGateFor(db: object): MergeGate {
  const existing = mergeGates.get(db);
  if (existing !== undefined) return existing;
  const created: MergeGate = { chain: Promise.resolve() };
  mergeGates.set(db, created);
  return created;
}

type Work =
  | {
      readonly kind: 'schema';
      readonly action: 'migrate' | 'clear';
      readonly targetVersion: number;
    }
  | {
      readonly kind: 'full';
      readonly input: Omit<MergeFullInput, 'onRebasedPending' | 'isCurrent'>;
    }
  | {
      readonly kind: 'images';
      readonly tables: EntityTables;
      readonly push: RowPush | undefined;
    }
  | { readonly kind: 'deny'; readonly args: Parameters<typeof denyScope>[1] }
  | { readonly kind: 'wipe'; readonly replay: 'all' | 'marked' };
export type MergeProgramInput = {
  readonly work:
    | Work
    | {
        readonly kind: 'result';
        readonly input: Omit<ResultMergeInput, 'isCurrent' | 'pinned'>;
        readonly pinned: readonly string[];
      };
  readonly clientId: string | undefined;
  readonly identity: Pick<
    MutationEnv,
    'actorId' | 'deviceId' | 'accountId' | 'isAnon'
  >;
  readonly nowIso: string;
  readonly gamesLoaded: boolean;
};

const registered = new WeakMap<
  MutationEnv,
  { module: string; gamesLoaded: boolean }
>();
export function registerMergeProgram(
  env: MutationEnv,
  module: string,
  gamesLoaded: boolean
): void {
  assert.nonEmptyString(module, 'Merge program module required');
  registered.set(env, { module, gamesLoaded });
}

class ProgramRollback extends Error {
  constructor(readonly outcome: 'stale' | undefined) {
    super(outcome ?? 'Merge program unavailable');
  }
}

type RequestedWork =
  | Work
  | { readonly kind: 'result'; readonly input: ResultMergeInput };

function serializeWork(work: RequestedWork): MergeProgramInput['work'] {
  if (work.kind !== 'result') return work;
  const { pinned, isCurrent: _current, ...input } = work.input;
  return { kind: 'result', input, pinned: [...pinned()] };
}

function checkEvictions(evicted: unknown, input: ResultMergeInput): void {
  if (
    !Array.isArray(evicted) ||
    !evicted.every((scope): scope is string => typeof scope === 'string')
  )
    throw new Error('Invalid result eviction list');
  if (!evicted.length) return;
  const current = input.pinned();
  if (evicted.some((scope) => current.has(scope)))
    throw new ProgramRollback('stale');
}

function checkSchemaReply(
  reply: ProgramResult,
  work: Extract<Work, { kind: 'schema' }>
): void {
  if (
    reply['outcome'] !== 'applied' ||
    reply['targetVersion'] !== work.targetVersion ||
    reply['action'] !== work.action
  )
    throw new Error('Invalid local schema program response');
}

function checkedResult(reply: ProgramResult, work: RequestedWork) {
  const { outcome, changed, rebased, peerEmpty } = reply;
  if (work.kind === 'schema') checkSchemaReply(reply, work);
  if (outcome === 'stale') throw new ProgramRollback('stale');
  if (
    outcome !== 'applied' ||
    !Array.isArray(changed) ||
    !changed.every((table): table is string => typeof table === 'string') ||
    typeof rebased !== 'boolean' ||
    typeof peerEmpty !== 'boolean'
  )
    throw new Error('Invalid merge program response');
  if (work.kind === 'result') checkEvictions(reply['evicted'], work.input);
  return { changed, rebased, peerEmpty };
}

export type ProgramPrepareInput =
  | { readonly kind: 'prepare'; readonly target: 'base' }
  | { readonly kind: 'prepare'; readonly target: 'held-topics' }
  | {
      readonly kind: 'prepare';
      readonly target: 'replay';
      readonly gamesLoaded: boolean;
    };

type ProgramPrepareCache = {
  readonly done: Set<string>;
  readonly pending: Map<string, Promise<void>>;
};

const preparedPrograms = new WeakMap<object, ProgramPrepareCache>();

function prepareCacheFor(db: object): ProgramPrepareCache {
  let cache = preparedPrograms.get(db);
  if (cache === undefined) {
    cache = { done: new Set(), pending: new Map() };
    preparedPrograms.set(db, cache);
  }
  return cache;
}

export function prepareSqliteProgram(
  db: object,
  key: string,
  module: string,
  input: ProgramPrepareInput
): Promise<void> | undefined {
  const prepare = transactionProgramPreparers.get(db);
  if (prepare === undefined) return undefined;
  const cache = prepareCacheFor(db);
  if (cache.done.has(key)) return undefined;
  const existing = cache.pending.get(key);
  if (existing !== undefined) return existing;
  const pending = prepare({ module, input }).then(
    () => {
      if (cache.pending.get(key) === pending) cache.pending.delete(key);
      cache.done.add(key);
    },
    () => {
      if (cache.pending.get(key) === pending) cache.pending.delete(key);
    }
  );
  cache.pending.set(key, pending);
  return pending;
}

export function warmMergeProgramReplay(db: SqlClient, env: MutationEnv): void {
  const registration = registered.get(env);
  if (!registration) return;
  const key = `replay:${registration.module}:${registration.gamesLoaded ? '1' : '0'}`;
  void prepareSqliteProgram(db, key, registration.module, {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: registration.gamesLoaded,
  });
}

async function hasPendingForClient(
  db: SqlClient,
  clientId: string
): Promise<boolean> {
  const pending = await db.query(sql<{ readonly hit: number }>`
    SELECT 1 AS hit
    FROM sync_engine_mutations
    WHERE client_id = ${clientId}
      AND deleted_at IS NULL
    LIMIT 1
  `);
  return pending.length > 0;
}

async function prepareReplayOutsideTx(
  deps: Pick<MergeApplierDeps, 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  registration: { readonly module: string; readonly gamesLoaded: boolean },
  workKind: RequestedWork['kind']
): Promise<void> {
  const replayKey = `replay:${registration.module}:${registration.gamesLoaded ? '1' : '0'}`;
  const cache = prepareCacheFor(deps.db);
  if (cache.done.has(replayKey)) return;
  const inFlight = cache.pending.get(replayKey);
  if (inFlight !== undefined) {
    await inFlight;
    return;
  }
  const needsReplay =
    workKind === 'wipe' ||
    (deps.clientId !== undefined &&
      (await hasPendingForClient(deps.db, deps.clientId)));
  if (!needsReplay) return;
  await prepareSqliteProgram(deps.db, replayKey, registration.module, {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: registration.gamesLoaded,
  });
}

async function prepareMergeProgramOutsideTx(
  deps: Pick<MergeApplierDeps, 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  registration: { readonly module: string; readonly gamesLoaded: boolean },
  work: RequestedWork
): Promise<void> {
  if (!transactionProgramPreparers.has(deps.db)) return;
  await prepareSqliteProgram(
    deps.db,
    `base:${registration.module}`,
    registration.module,
    { kind: 'prepare', target: 'base' }
  );
  if (work.kind === 'wipe' || work.kind === 'full' || work.kind === 'images') {
    await prepareReplayOutsideTx(deps, registration, work.kind);
  }
}

function runMergeProgramTx(args: {
  readonly deps: Pick<MergeApplierDeps, 'env' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly registration: {
    readonly module: string;
    readonly gamesLoaded: boolean;
  };
  readonly work: RequestedWork;
  readonly isCurrent: (() => boolean) | undefined;
}) {
  const { deps, registration, work, isCurrent } = args;
  const { actorId, deviceId, accountId, isAnon } = deps.env;
  const canPipelineCommit =
    isCurrent === undefined && (work.kind === 'images' || work.kind === 'deny');
  return deps.db.transaction(async (tx) => {
    const run = transactionPrograms.get(tx);
    if (!run) throw new ProgramRollback(undefined);
    if (isCurrent?.() === false) throw new ProgramRollback('stale');
    const input: MergeProgramInput = {
      work: serializeWork(work),
      clientId: deps.clientId,
      identity: { actorId, deviceId, accountId, isAnon },
      nowIso: deps.env.now().toISOString(),
      gamesLoaded: registration.gamesLoaded,
    };
    const pending = run({ module: registration.module, input });
    if (canPipelineCommit) schedulePipelinedCommit(tx);
    const reply = await pending;
    if (reply === null) throw new ProgramRollback(undefined);
    if (isCurrent?.() === false) throw new ProgramRollback('stale');
    return checkedResult(reply, work);
  });
}

export async function tryMergeProgram(
  deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  work: RequestedWork,
  fence?: MergeFullInput
): Promise<'applied' | 'stale' | undefined> {
  const registration = registered.get(deps.env);
  if (!registration) return;
  await prepareMergeProgramOutsideTx(deps, registration, work);
  const isCurrent =
    work.kind === 'result' ? work.input.isCurrent : fence?.isCurrent;
  const commitEmpty = peerEmptyProbe(deps.db);
  try {
    const result = await runMergeProgramTx({
      deps,
      registration,
      work,
      isCurrent,
    });
    if (work.kind === 'schema') {
      invalidateTableColumnsCache(deps.db);
      invalidateOptimisticPeerCache(deps.db);
    } else if (result.peerEmpty) commitEmpty();
    if (result.rebased) fence?.onRebasedPending?.();
    if (result.changed.length) deps.bus.emit(result.changed);
    return 'applied';
  } catch (error) {
    if (error instanceof ProgramRollback) return error.outcome;
    throw error;
  }
}
