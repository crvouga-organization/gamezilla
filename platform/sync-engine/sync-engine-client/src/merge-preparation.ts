import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import {
  programPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  MAX_SQLITE_VARS,
  type MergeBatch,
  type MergeGroup,
  mergePlan,
} from '@platform/sync-engine-wire-client/merge-plan';
import {
  type EntityTables,
  isPackedTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type {
  denyScope,
  MergeApplierDeps,
  MergeFullInput,
  ResultMergeInput,
} from './merge';
import {
  invalidateTableColumnsCache,
  prefetchTableColumns,
  resolveDbCacheKey,
} from './merge-upsert';
import {
  invalidateOptimisticPeerCache,
  isOptimisticPeerCacheKnownEmpty,
  peerEmptyProbe,
} from './optimistic-peer-rows';
import type { RowPush } from './scope-progress';

const BULK_ROWS = 512;
type Planner = ActorRef<MergeBatch, MergeGroup[]>;
const planners = new WeakMap<SqlClient, Planner>();
const workerTransactionDbs = new WeakSet<object>();
const queuedMutationDbs = new WeakSet<object>();
const prepareSeqs = new WeakMap<object, number>();

export function markWorkerTransactionDb(db: object): void {
  workerTransactionDbs.add(db);
}

export function noteLocalMutationQueued(db: object): void {
  queuedMutationDbs.add(resolveDbCacheKey(db));
}

function hasLocalMutationQueued(db: object): boolean {
  return queuedMutationDbs.has(resolveDbCacheKey(db));
}

function nextPrepareIdFor(db: object, clientId: string | undefined): string {
  const key = resolveDbCacheKey(db);
  const next = (prepareSeqs.get(key) ?? 0) + 1;
  prepareSeqs.set(key, next);
  return `${clientId ?? ''}:${next}`;
}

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
  if (workerTransactionDbs.has(db)) return undefined;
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
  readonly prepareId?: string;
  readonly prepareReplay?: boolean;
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

function shouldPrepareReplay(db: SqlClient, work: RequestedWork): boolean {
  if (work.kind === 'wipe') return true;
  if (work.kind !== 'full' && work.kind !== 'images') return false;
  return !isOptimisticPeerCacheKnownEmpty(db) || hasLocalMutationQueued(db);
}

function buildMergeProgramInput(args: {
  readonly deps: Pick<MergeApplierDeps, 'env' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly work: RequestedWork;
  readonly gamesLoaded: boolean;
}): MergeProgramInput {
  const { deps, work, gamesLoaded } = args;
  const { actorId, deviceId, accountId, isAnon } = deps.env;
  const needsUnpack = work.kind === 'full' && isPackedTables(work.input.tables);
  const prepareReplay = shouldPrepareReplay(deps.db, work);
  return {
    work: serializeWork(work),
    clientId: deps.clientId,
    identity: { actorId, deviceId, accountId, isAnon },
    nowIso: deps.env.now().toISOString(),
    gamesLoaded,
    ...(needsUnpack
      ? { prepareId: nextPrepareIdFor(deps.db, deps.clientId) }
      : {}),
    ...(prepareReplay ? { prepareReplay: true } : {}),
  };
}

async function prepareMergeIfSupported(args: {
  readonly db: SqlClient;
  readonly module: string;
  readonly input: MergeProgramInput;
  readonly isCurrent: (() => boolean) | undefined;
}): Promise<boolean> {
  const prepare = programPreparers.get(args.db);
  if (prepare === undefined) return true;
  if (args.isCurrent?.() === false) return false;
  await prepare({ module: args.module, input: args.input });
  return args.isCurrent?.() !== false;
}

function finishMergeProgram(args: {
  readonly deps: Pick<MergeApplierDeps, 'bus' | 'db'>;
  readonly work: RequestedWork;
  readonly result: ReturnType<typeof checkedResult>;
  readonly commitEmpty: () => void;
  readonly fence?: MergeFullInput | undefined;
}): void {
  const { deps, work, result, commitEmpty, fence } = args;
  if (work.kind === 'schema') {
    invalidateTableColumnsCache(deps.db);
    invalidateOptimisticPeerCache(deps.db);
  } else if (result.peerEmpty) commitEmpty();
  if (result.rebased) fence?.onRebasedPending?.();
  if (result.changed.length) deps.bus.emit(result.changed);
}

export async function tryMergeProgram(
  deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  work: RequestedWork,
  fence?: MergeFullInput
): Promise<'applied' | 'stale' | undefined> {
  const registration = registered.get(deps.env);
  if (!registration) return;
  const isCurrent =
    work.kind === 'result' ? work.input.isCurrent : fence?.isCurrent;
  const input = buildMergeProgramInput({
    deps,
    work,
    gamesLoaded: registration.gamesLoaded,
  });
  if (
    !(await prepareMergeIfSupported({
      db: deps.db,
      module: registration.module,
      input,
      isCurrent,
    }))
  ) {
    return 'stale';
  }
  const commitEmpty = peerEmptyProbe(deps.db);
  try {
    const result = await deps.db.transaction(async (tx) => {
      const run = transactionPrograms.get(tx);
      if (!run) throw new ProgramRollback(undefined);
      if (isCurrent?.() === false) throw new ProgramRollback('stale');
      const reply = await run({ module: registration.module, input });
      if (reply === null) throw new ProgramRollback(undefined);
      if (isCurrent?.() === false) throw new ProgramRollback('stale');
      return checkedResult(reply, work);
    });
    finishMergeProgram({ deps, work, result, commitEmpty, fence });
    return 'applied';
  } catch (error) {
    if (error instanceof ProgramRollback) return error.outcome;
    throw error;
  }
}
