import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import {
  type ProgramPrepareInput,
  preparedProgramEntry,
  prepareSqliteProgram,
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  type EntityTables,
  isPackedTables,
  type MergeTables,
  tableCounts,
  unpackTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { denyScope, ResultMergeInput } from './merge';
import type { MergeApplierDeps, MergeFullInput } from './merge-upsert';
import {
  invalidateTableColumnsCache,
  pendingForegroundWrites,
  resolveDbCacheKey,
} from './merge-upsert';
import {
  invalidateOptimisticPeerCache,
  peerEmptyProbe,
} from './optimistic-peer-rows';
import { assertMergeRowIds, MERGE_WRITE_CHUNK_ROWS } from './result-merge';
import type { RowPush } from './scope-progress';

function mergeRowCount(tables: MergeTables): number {
  return isPackedTables(tables)
    ? tables.rowCount
    : tableCounts(tables).rowCount;
}

export type { ProgramPrepareInput };

const prepareSeqs = new WeakMap<object, number>();

function nextPrepareIdFor(db: object, clientId: string | undefined): string {
  const key = resolveDbCacheKey(db);
  const next = (prepareSeqs.get(key) ?? 0) + 1;
  prepareSeqs.set(key, next);
  return `${clientId ?? ''}:${next}`;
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
};

export type MergeTablesPrepareInput = {
  readonly kind: 'prepare';
  readonly target: 'packed-tables';
  readonly prepareId: string;
  readonly tables: Extract<MergeTables, { readonly bytes: Blob }>;
  readonly checkpoint: string;
  readonly hash: string;
};

export type MergeProgramRegistration = {
  readonly module: string;
  readonly gamesLoaded: boolean;
};
const registered = new WeakMap<MutationEnv, MergeProgramRegistration>();

export function mergeProgramFor(
  env: MutationEnv
): MergeProgramRegistration | undefined {
  return registered.get(env);
}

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

export type RequestedWork =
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

export function checkedResult(reply: ProgramResult, work: RequestedWork) {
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

export function warmMergeProgramReplay(db: SqlClient, env: MutationEnv): void {
  const registration = registered.get(env);
  if (!registration) return;
  void prepareSqliteProgram(db, registration.module, {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: registration.gamesLoaded,
  });
}

export async function prepareReplayOutsideTx(
  deps: Pick<MergeApplierDeps, 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  registration: { readonly module: string; readonly gamesLoaded: boolean },
  workKind: RequestedWork['kind']
): Promise<void> {
  const input: ProgramPrepareInput = {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: registration.gamesLoaded,
  };
  const entry = preparedProgramEntry(deps.db, registration.module, input);
  if (entry !== undefined) {
    if (entry !== true) await entry;
    return;
  }
  if (workKind !== 'wipe') {
    if (deps.clientId === undefined) return;
    const rows = await deps.db.query(
      sql<{
        readonly hit: number;
      }>`SELECT 1 AS hit FROM sync_engine_mutations WHERE client_id = ${deps.clientId} AND deleted_at IS NULL LIMIT 1`
    );
    if (rows.length === 0) return;
  }
  await prepareSqliteProgram(deps.db, registration.module, input);
}

export async function preparePackedTablesOutsideTx(
  deps: Pick<MergeApplierDeps, 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  registration: { readonly module: string },
  work: RequestedWork
): Promise<string | undefined> {
  if (work.kind !== 'full' || !isPackedTables(work.input.tables)) return;
  const prepare = transactionProgramPreparers.get(deps.db);
  if (prepare === undefined) return;
  const prepareId = nextPrepareIdFor(deps.db, deps.clientId);
  const input: MergeTablesPrepareInput = {
    kind: 'prepare',
    target: 'packed-tables',
    prepareId,
    tables: work.input.tables,
    checkpoint: work.input.checkpoint,
    hash: work.input.hash,
  };
  await prepare({ module: registration.module, input });
  return prepareId;
}

export async function prepareBaseProgram(
  db: SqlClient,
  registration: { readonly module: string }
): Promise<void> {
  await prepareSqliteProgram(db, registration.module, {
    kind: 'prepare',
    target: 'base',
  });
}

async function prepareMergeProgramOutsideTx(
  deps: Pick<MergeApplierDeps, 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  registration: { readonly module: string; readonly gamesLoaded: boolean },
  work: RequestedWork
): Promise<string | undefined> {
  if (!transactionProgramPreparers.has(deps.db)) return undefined;
  await prepareBaseProgram(deps.db, registration);
  const replay =
    work.kind === 'wipe' || work.kind === 'full' || work.kind === 'images'
      ? prepareReplayOutsideTx(deps, registration, work.kind)
      : Promise.resolve();
  const [, prepareId] = await Promise.all([
    replay,
    preparePackedTablesOutsideTx(deps, registration, work),
  ]);
  return prepareId;
}

export function programInputFor(args: {
  readonly deps: Pick<MergeApplierDeps, 'env'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly gamesLoaded: boolean;
  readonly work: RequestedWork;
  readonly prepareId: string | undefined;
}): MergeProgramInput {
  const { deps, gamesLoaded, work, prepareId } = args;
  const { actorId, deviceId, accountId, isAnon } = deps.env;
  return {
    work: serializeWork(work),
    clientId: deps.clientId,
    identity: { actorId, deviceId, accountId, isAnon },
    nowIso: deps.env.now().toISOString(),
    gamesLoaded,
    ...(prepareId === undefined ? {} : { prepareId }),
  };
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
  readonly prepareId: string | undefined;
}) {
  const { deps, registration, work, isCurrent, prepareId } = args;
  const canPipelineCommit =
    isCurrent === undefined && (work.kind === 'images' || work.kind === 'deny');
  return deps.db.transaction(async (tx) => {
    const run = transactionPrograms.get(tx);
    if (!run) throw new ProgramRollback(undefined);
    if (isCurrent?.() === false) throw new ProgramRollback('stale');
    const input = programInputFor({
      deps,
      gamesLoaded: registration.gamesLoaded,
      work,
      prepareId,
    });
    const pending = run({ module: registration.module, input });
    const reply = await pending;
    if (reply === null) throw new ProgramRollback(undefined);
    if (isCurrent?.() === false) throw new ProgramRollback('stale');
    const result = checkedResult(reply, work);
    if (canPipelineCommit) schedulePipelinedCommit(tx);
    return result;
  });
}

async function runPreparedMergeProgram(args: {
  readonly deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly registration: {
    readonly module: string;
    readonly gamesLoaded: boolean;
  };
  readonly work: RequestedWork;
  readonly fence: MergeFullInput | undefined;
  readonly prepareId: string | undefined;
  readonly emit?: boolean;
  readonly collectChanged?: Set<string>;
}): Promise<'applied' | 'stale'> {
  const { deps, registration, work, fence, prepareId } = args;
  const isCurrent =
    work.kind === 'result' ? work.input.isCurrent : fence?.isCurrent;
  const commitEmpty = peerEmptyProbe(deps.db);
  const result = await runMergeProgramTx({
    deps,
    registration,
    work,
    isCurrent,
    prepareId,
  });
  if (work.kind === 'schema') {
    invalidateTableColumnsCache(deps.db);
    invalidateOptimisticPeerCache(deps.db);
  } else if (result.peerEmpty) commitEmpty();
  if (result.rebased) fence?.onRebasedPending?.();
  for (const table of result.changed) args.collectChanged?.add(table);
  if (args.emit !== false && result.changed.length)
    deps.bus.emit(result.changed);
  return 'applied';
}

async function applyChunkedFullMergeProgram(args: {
  readonly deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly registration: {
    readonly module: string;
    readonly gamesLoaded: boolean;
  };
  readonly input: Omit<MergeFullInput, 'onRebasedPending' | 'isCurrent'>;
  readonly fence: MergeFullInput | undefined;
  readonly prepareId: string | undefined;
  readonly changed: Set<string>;
}): Promise<'applied' | 'stale'> {
  const { deps, registration, input, fence, prepareId, changed } = args;
  const rowCount = mergeRowCount(input.tables);
  const chunkCount = Math.ceil(rowCount / MERGE_WRITE_CHUNK_ROWS);
  for (let chunk = 0; chunk < chunkCount; chunk += 1) {
    if (fence?.isCurrent?.() === false) return 'stale';
    await runPreparedMergeProgram({
      deps,
      registration,
      work: {
        kind: 'full',
        input: {
          ...input,
          mergePhase: 'apply',
          rowOffset: chunk * MERGE_WRITE_CHUNK_ROWS,
          rowLimit: MERGE_WRITE_CHUNK_ROWS,
        },
      },
      fence,
      prepareId,
      emit: false,
      collectChanged: changed,
    });
    const writes = pendingForegroundWrites(deps.db);
    if (writes !== undefined) await writes;
  }
  if (fence?.isCurrent?.() === false) return 'stale';
  return runPreparedMergeProgram({
    deps,
    registration,
    work: {
      kind: 'full',
      input: { ...input, mergePhase: 'finish' },
    },
    fence,
    prepareId,
    emit: false,
    collectChanged: changed,
  });
}

async function tryChunkedFullMergeProgram(args: {
  readonly deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>;
  readonly registration: {
    readonly module: string;
    readonly gamesLoaded: boolean;
  };
  readonly input: Omit<MergeFullInput, 'onRebasedPending' | 'isCurrent'>;
  readonly fence: MergeFullInput | undefined;
}): Promise<'applied' | 'stale'> {
  const { deps, registration, input, fence } = args;
  if (fence?.isCurrent?.() === false) return 'stale';
  const tables = isPackedTables(input.tables)
    ? await unpackTables(input.tables, input)
    : input.tables;
  assertMergeRowIds(tables);
  const prepareId = await prepareMergeProgramOutsideTx(deps, registration, {
    kind: 'full',
    input,
  });
  const changed = new Set<string>(Object.keys(tables));
  try {
    const finished = await applyChunkedFullMergeProgram({
      deps,
      registration,
      input,
      fence,
      prepareId,
      changed,
    });
    if (finished === 'applied') deps.bus.emit([...changed]);
    return finished;
  } catch (error) {
    if (error instanceof ProgramRollback && error.outcome !== undefined)
      return error.outcome;
    throw error;
  }
}

export async function tryMergeProgram(
  deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  work: RequestedWork,
  fence?: MergeFullInput
): Promise<'applied' | 'stale' | undefined> {
  const registration = registered.get(deps.env);
  if (!registration) return;
  if (
    work.kind === 'full' &&
    work.input.mergePhase === undefined &&
    mergeRowCount(work.input.tables) > MERGE_WRITE_CHUNK_ROWS
  ) {
    try {
      return await tryChunkedFullMergeProgram({
        deps,
        registration,
        input: work.input,
        fence,
      });
    } catch (error) {
      if (error instanceof ProgramRollback) return error.outcome;
      throw error;
    }
  }
  const prepareId = await prepareMergeProgramOutsideTx(
    deps,
    registration,
    work
  );
  try {
    return await runPreparedMergeProgram({
      deps,
      registration,
      work,
      fence,
      prepareId,
    });
  } catch (error) {
    if (error instanceof ProgramRollback) return error.outcome;
    throw error;
  }
}
