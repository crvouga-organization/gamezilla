import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import {
  activeSpan,
  observeSync,
  observeSyncNow,
} from '@pkgs/observability-root-shared-ts/span';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationEnv,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { compareCheckpoint } from '@pkgs/sync-engine-shared-ts/push-applied';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import type {
  QueryRow,
  ResultSnapshotWire,
} from '@pkgs/sync-engine-shared-ts/v2';
import type { SnapshotKind } from '@pkgs/sync-engine-snapshots-client-ts/query-snapshots';
import {
  deniedSnapshotWrite,
  entitySnapshotWrite,
  readSnapshotRow,
  resultSnapshotWrite,
  upsertSnapshot,
} from '@pkgs/sync-engine-snapshots-client-ts/query-snapshots';
import type {
  RetainedResult,
  RetentionLimits,
} from '@pkgs/sync-engine-snapshots-client-ts/result-retention';
import {
  chooseEvictions,
  deleteEvictedResults,
  readRetainedResults,
} from '@pkgs/sync-engine-snapshots-client-ts/result-retention';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
} from './create-mutation-client';
import {
  type MutationRegistrySource,
  peekMutationRegistry,
  resolveMutationRegistry,
} from './framework-options';
import {
  allTableColumnsCached,
  assertCompleteNewRowImages,
  bindTxToDb,
  isValidTableName,
  mergeTable,
  warmTableColumns,
} from './merge-upsert';
import {
  clearOptimisticPeerRows,
  hasActivePeerMarkers,
  healOptimisticPeerOrphans,
} from './optimistic-peer-rows';
import { replayWithSavepoints } from './replay-savepoint';
import type { TableChangeBus } from './table-change-bus';

export type MergeFullInput = {
  readonly scopeHash: string;
  readonly queryName?: string;
  readonly checkpoint: string;
  readonly hash: string;
  readonly tables: Readonly<Record<string, readonly QueryRow[]>>;
  readonly isCurrent?: () => boolean;
  readonly onRebasedPending?: () => void;
};

export type MergeApplierDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly bus: TableChangeBus;
  readonly clientId: string;
};

type MergeGate = { chain: Promise<void> };
const mergeGates = new WeakMap<object, MergeGate>();

function mergeGateFor(db: object): MergeGate {
  const existing = mergeGates.get(db);
  if (existing !== undefined) return existing;
  const created: MergeGate = { chain: Promise.resolve() };
  mergeGates.set(db, created);
  return created;
}

export async function withMergeSingleFlight<T>(
  db: object,
  write: () => Promise<T>
): Promise<T> {
  const gate = mergeGateFor(db);
  const previous = gate.chain;
  const ready = observeSync('queue', () => previous);
  const execute = () => observeSync('merge', write);
  const run = ready.then(execute, execute);
  gate.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function isStale(
  tx: SqlClient,
  scopeHash: string,
  checkpoint: string
): Promise<boolean> {
  const meta = await tx.query(sql<{ last_checkpoint: string | null }>`
    SELECT last_checkpoint FROM sync_engine_scope_meta
    WHERE scope_hash = ${scopeHash}
      AND deleted_at IS NULL
    LIMIT 1
  `);
  const prev = meta[0]?.last_checkpoint ?? null;
  if (prev === null) return false;
  return compareCheckpoint(checkpoint, prev) <= 0;
}

export async function touchScopeMeta(
  tx: SqlClient,
  input: Pick<MergeFullInput, 'scopeHash' | 'checkpoint' | 'hash'>,
  now: () => Date
): Promise<void> {
  const nowIso = now().toISOString();
  await tx.run(sql`
    INSERT INTO sync_engine_scope_meta (
      id, scope_hash, last_active_at, last_checkpoint, last_hash,
      created_at, updated_at, deleted_at
    )
    VALUES (
      ${input.scopeHash},
      ${input.scopeHash},
      ${nowIso},
      ${input.checkpoint},
      ${input.hash},
      ${nowIso},
      ${nowIso},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      last_checkpoint = excluded.last_checkpoint,
      last_hash = excluded.last_hash,
      last_active_at = excluded.last_active_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL
  `);
}

type PendingMutation = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
};

async function prepareRebaseDeps(
  deps: Pick<MergeApplierDeps, 'db' | 'registry' | 'clientId'>,
  replay: 'all' | 'marked' = 'all'
): Promise<void> {
  if (
    LOCAL_WRITE_CAPTURE.peek() !== undefined &&
    peekMutationRegistry(deps.registry) !== undefined
  ) {
    return;
  }
  const pending = await deps.db.query(sql<{ readonly hit: number }>`
    SELECT 1 AS hit
    FROM sync_engine_mutations
    WHERE client_id = ${deps.clientId}
      AND deleted_at IS NULL
    ${replay === 'marked' ? sql`AND cache_replay_required = 1` : sql``}
    LIMIT 1
  `);
  if (pending.length === 0) return;
  await Promise.all([
    resolveMutationRegistry(deps.registry),
    LOCAL_WRITE_CAPTURE.load(),
  ]);
}

type RunnablePending = {
  readonly mutation: MutationRegistry[string];
  readonly value: unknown;
  readonly env: MutationEnv;
};

async function collectRunnablePending(
  pending: readonly PendingMutation[],
  deps: Pick<MergeApplierDeps, 'registry' | 'env'>
): Promise<readonly RunnablePending[]> {
  const registry = await resolveMutationRegistry(deps.registry);
  const runnable: RunnablePending[] = [];
  for (const row of pending) {
    const mutation = Object.hasOwn(registry, row.name)
      ? registry[row.name]
      : undefined;
    if (mutation === undefined) continue;
    let rawArgs: unknown;
    try {
      rawArgs = JSON.parse(row.args);
    } catch {
      continue;
    }
    const parsed = await parseStandardSchema(mutation.args, rawArgs);
    if (!parsed.ok) continue;
    runnable.push({
      mutation,
      value: parsed.value,
      env: { ...deps.env, now: () => new Date(row.created_at) },
    });
  }
  return runnable;
}

function loadPendingMutations(
  tx: SqlClient,
  clientId: string,
  replay: 'all' | 'marked' = 'all'
): Promise<PendingMutation[]> {
  return tx.query(sql<PendingMutation>`
    SELECT id, name, args, created_at
    FROM sync_engine_mutations
    WHERE client_id = ${clientId}
      AND deleted_at IS NULL
    ${replay === 'marked' ? sql`AND cache_replay_required = 1` : sql``}
    ORDER BY seq ASC
  `);
}

async function rebasePending(
  tx: SqlClient,
  deps: Pick<MergeApplierDeps, 'registry' | 'env' | 'clientId'>,
  changed: Set<string>,
  replay: 'all' | 'marked' = 'all',
  preloaded?: readonly PendingMutation[]
): Promise<boolean> {
  const pending =
    preloaded ?? (await loadPendingMutations(tx, deps.clientId, replay));
  activeSpan()?.setAttribute(ATTR.APP_SYNC_BATCH_SIZE, pending.length);
  if (pending.length === 0) return false;
  for (const row of pending) {
    assert.ok(row.id.length > 0, 'sync_engine_mutations id must be non-empty');
    assert.ok(
      row.name.length > 0,
      'sync_engine_mutations name must be non-empty'
    );
  }
  const runnable = await collectRunnablePending(pending, deps);
  if (runnable.length > 0) {
    const { wrapMutationDbWithFallback } = await LOCAL_WRITE_CAPTURE.load();
    const writes: Array<(db: SqlTx) => Promise<void>> = runnable.map(
      ({ mutation, value, env }) =>
        async (db) => {
          const wrapped = wrapMutationDbWithFallback(db, env, () =>
            AST_MUTATION_SQL.load()
          );
          await mutation.run({ tx: wrapped.tx, env }, value);
          for (const table of wrapped.getCapture().tables) changed.add(table);
        }
    );
    await replayWithSavepoints(tx, writes);
  }
  if (replay === 'marked' && pending.length > 0) {
    await tx.run(sql`UPDATE sync_engine_mutations SET cache_replay_required = NULL
      WHERE client_id = ${deps.clientId} AND cache_replay_required = 1 AND deleted_at IS NULL`);
  }
  return pending.length > 0;
}

export async function reapplyPendingAfterWipe(
  deps: MergeApplierDeps,
  replay: 'all' | 'marked' = 'all'
): Promise<void> {
  await withMergeSingleFlight(deps.db, async () => {
    await prepareRebaseDeps(deps, replay);
    const changed = new Set<string>();
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      await observeSync('rebase', () =>
        rebasePending(tx, deps, changed, replay)
      );
    });
    if (changed.size > 0)
      observeSyncNow('notify', () => deps.bus.emit([...changed]));
  });
}

function recordEmptyRebaseSpan(): void {
  observeSyncNow('rebase', () => {
    activeSpan()?.setAttribute(ATTR.APP_SYNC_BATCH_SIZE, 0);
  });
}

function mergeTablesInParallel(
  tx: SqlClient,
  deps: MergeApplierDeps,
  entries: readonly (readonly [string, readonly QueryRow[]])[],
  changed: Set<string>,
  skipInvalidIds?: boolean
): Promise<unknown>[] {
  return entries.map(([table, rows]) =>
    mergeTable({
      tx,
      table,
      rows,
      env: deps.env,
      ...(skipInvalidIds === true ? { skipInvalidIds: true } : {}),
    }).then((ok) => {
      if (ok) changed.add(table);
    })
  );
}

const SCOPE_RAISE_CHUNK = 200;

type ScopeCheckpointRow = {
  readonly scope_hash: string;
  readonly last_checkpoint: string | null;
};

async function readScopeCheckpoints(
  tx: SqlClient,
  scopes: readonly string[]
): Promise<readonly ScopeCheckpointRow[]> {
  if (scopes.length === 0) return [];
  const chunkCount = Math.ceil(scopes.length / SCOPE_RAISE_CHUNK);
  const queries: Promise<ScopeCheckpointRow[]>[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = scopes.slice(
      index * SCOPE_RAISE_CHUNK,
      (index + 1) * SCOPE_RAISE_CHUNK
    );
    queries.push(
      tx.query(sql<ScopeCheckpointRow>`
        SELECT scope_hash, last_checkpoint FROM sync_engine_scope_meta
        WHERE scope_hash IN (${join(chunk)})
          AND deleted_at IS NULL
      `)
    );
  }
  return (await Promise.all(queries)).flat();
}

function writeScopeCheckpointRaises(
  tx: SqlClient,
  rows: readonly ScopeCheckpointRow[],
  checkpoint: string,
  nowIso: string
): Promise<unknown>[] {
  const behind = rows.filter(
    (row) =>
      row.last_checkpoint === null ||
      compareCheckpoint(checkpoint, row.last_checkpoint) > 0
  );
  if (behind.length === 0) return [];
  const chunkCount = Math.ceil(behind.length / SCOPE_RAISE_CHUNK);
  const writes: Promise<unknown>[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = behind.slice(
      index * SCOPE_RAISE_CHUNK,
      (index + 1) * SCOPE_RAISE_CHUNK
    );
    const unchanged = chunk.map((row) =>
      row.last_checkpoint === null
        ? sql`(scope_hash = ${row.scope_hash} AND last_checkpoint IS NULL)`
        : sql`(scope_hash = ${row.scope_hash} AND last_checkpoint = ${row.last_checkpoint})`
    );
    writes.push(
      tx.run(sql`
        UPDATE sync_engine_scope_meta
        SET last_checkpoint = ${checkpoint}, updated_at = ${nowIso}
        WHERE (${join(unchanged, ' OR ')})
          AND deleted_at IS NULL
      `)
    );
  }
  return writes;
}

async function runMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  activeSpan()?.setAttribute(
    ATTR.APP_SYNC_ROWS,
    Object.values(input.tables).reduce((sum, rows) => sum + rows.length, 0)
  );
  activeSpan()?.setAttribute(
    ATTR.APP_SYNC_TABLES,
    Object.keys(input.tables).length
  );
  let applied = false;
  const changed = new Set<string>();
  const nonEmptyEntries = Object.entries(input.tables).filter(
    ([, rows]) => rows.length > 0
  );
  await Promise.all([
    prepareRebaseDeps(deps),
    warmTableColumns(
      deps.db,
      nonEmptyEntries.map(([table]) => table)
    ),
  ]);
  await deps.db.transaction(async (tx) => {
    bindTxToDb(tx, deps.db);
    if (input.isCurrent?.() === false) return;
    const [stale, hasPeerMarkers, pending] = await Promise.all([
      isStale(tx, input.scopeHash, input.checkpoint),
      hasActivePeerMarkers(tx),
      loadPendingMutations(tx, deps.clientId),
    ]);
    if (stale || input.isCurrent?.() === false) return;
    const nowIso = deps.env.now().toISOString();
    const writes: Promise<unknown>[] = [
      ...mergeTablesInParallel(tx, deps, nonEmptyEntries, changed),
      touchScopeMeta(tx, input, deps.env.now),
    ];
    if (input.queryName !== undefined) {
      writes.push(
        upsertSnapshot(
          tx,
          entitySnapshotWrite({
            scope: input.scopeHash,
            queryName: input.queryName,
            checkpoint: input.checkpoint,
            hash: input.hash,
            validatedAt: nowIso,
          }),
          nowIso
        ).then(() => {
          changed.add('sync_engine_query_snapshots');
        })
      );
    }
    const canPipelineCommit =
      !hasPeerMarkers &&
      pending.length === 0 &&
      allTableColumnsCached(
        tx,
        nonEmptyEntries.map(([table]) => table)
      );
    if (canPipelineCommit) schedulePipelinedCommit(tx);
    await Promise.all(writes);
    if (hasPeerMarkers) {
      for (const table of await healOptimisticPeerOrphans(
        tx,
        input.tables,
        nowIso,
        { hasMarkers: true }
      )) {
        changed.add(table);
      }
    }
    if (pending.length === 0) {
      recordEmptyRebaseSpan();
    } else {
      const rebased = await observeSync('rebase', () =>
        rebasePending(tx, deps, changed, 'all', pending)
      );
      if (rebased) input.onRebasedPending?.();
    }
    applied = true;
  });
  if (!applied) return 'stale';
  observeSyncNow('notify', () => deps.bus.emit([...changed]));
  return 'applied';
}

export async function applyFullMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  return withMergeSingleFlight(deps.db, () => runMerge(deps, input));
}

function filterDeviceOwnedRows(
  deps: MergeApplierDeps,
  rows: readonly QueryRow[]
): readonly QueryRow[] {
  if (rows.length === 0) return rows;
  const sample = rows[0];
  if (sample === undefined || !('device_id' in sample)) return rows;
  return rows.filter((row) => {
    const owner = row['device_id'];
    return typeof owner !== 'string' || owner === deps.env.deviceId;
  });
}

export type RowImageCheckpointRaise = {
  readonly checkpoint: string;
  readonly scopes: readonly string[];
};

export async function applyRowImages(
  deps: MergeApplierDeps,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  opts?: {
    readonly raise?: RowImageCheckpointRaise;
  }
): Promise<void> {
  const filtered: Record<string, readonly QueryRow[]> = {};
  for (const [table, rows] of Object.entries(tables)) {
    if (!isValidTableName(table)) continue;
    filtered[table] = filterDeviceOwnedRows(deps, rows);
  }
  const nonEmptyEntries = Object.entries(filtered).filter(
    ([, rows]) => rows.length > 0
  );
  await withMergeSingleFlight(deps.db, async () => {
    await Promise.all([
      prepareRebaseDeps(deps),
      warmTableColumns(
        deps.db,
        nonEmptyEntries.map(([table]) => table)
      ),
    ]);
    const changed = new Set<string>();
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      const [, pending, scopeRows] = await Promise.all([
        Promise.all(
          nonEmptyEntries.map(([table, rows]) =>
            observeSync(
              'validate',
              () => assertCompleteNewRowImages(tx, table, rows),
              { [ATTR.APP_SYNC_BATCH_SIZE]: rows.length }
            )
          )
        ),
        loadPendingMutations(tx, deps.clientId),
        opts?.raise !== undefined
          ? readScopeCheckpoints(tx, opts.raise.scopes)
          : Promise.resolve<readonly ScopeCheckpointRow[]>([]),
      ]);
      const nowIso = deps.env.now().toISOString();
      const writes: Promise<unknown>[] = [
        ...mergeTablesInParallel(tx, deps, nonEmptyEntries, changed, true),
        clearOptimisticPeerRows(tx, filtered, nowIso),
        ...(opts?.raise !== undefined
          ? writeScopeCheckpointRaises(
              tx,
              scopeRows,
              opts.raise.checkpoint,
              nowIso
            )
          : []),
      ];
      if (
        pending.length === 0 &&
        allTableColumnsCached(
          tx,
          nonEmptyEntries.map(([table]) => table)
        )
      ) {
        schedulePipelinedCommit(tx);
      }
      await Promise.all(writes);
      if (pending.length === 0) {
        recordEmptyRebaseSpan();
      } else {
        await observeSync('rebase', () =>
          rebasePending(tx, deps, changed, 'all', pending)
        );
      }
    });
    if (changed.size > 0)
      observeSyncNow('notify', () => deps.bus.emit([...changed]));
  });
}

export async function detachScope(
  deps: Pick<MergeApplierDeps, 'db' | 'bus' | 'env'>,
  scopeHash: string
): Promise<void> {
  const nowIso = deps.env.now().toISOString();
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.run(sql`
      UPDATE sync_engine_scope_meta
      SET deleted_at = ${nowIso}, updated_at = ${nowIso}
      WHERE scope_hash = ${scopeHash}
        AND deleted_at IS NULL
    `);
    observeSyncNow('notify', () => deps.bus.emit(['sync_engine_scope_meta']));
  });
}

type SnapshotDeps = Pick<MergeApplierDeps, 'db' | 'bus' | 'env'>;

export type ResultMergeInput = {
  readonly scopeHash: string;
  readonly queryName: string;
  readonly retention: string;
  readonly checkpoint: string;
  readonly hash: string;
  readonly result: ResultSnapshotWire;
  readonly isCurrent: () => boolean;
  readonly pinned: () => ReadonlySet<string>;
  readonly limits: RetentionLimits;
};

const SNAPSHOT_TABLES = [
  'sync_engine_query_snapshots',
  'sync_engine_scope_meta',
];

export async function applyResultSnapshot(
  deps: SnapshotDeps,
  input: ResultMergeInput
): Promise<'applied' | 'stale'> {
  let applied = false;
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      if (!input.isCurrent()) return;
      const [stale, stored, retained] = await Promise.all([
        isStale(tx, input.scopeHash, input.checkpoint),
        readSnapshotRow(tx, input.scopeHash),
        readRetainedResults(tx),
      ]);
      if (stale) return;
      if (
        stored?.checkpoint != null &&
        compareCheckpoint(input.checkpoint, stored.checkpoint) <= 0
      )
        return;
      const nowIso = deps.env.now().toISOString();
      const write = resultSnapshotWrite({
        scope: input.scopeHash,
        queryName: input.queryName,
        retention: input.retention,
        checkpoint: input.checkpoint,
        hash: input.hash,
        result: input.result,
        validatedAt: nowIso,
      });
      const updatedRetained: RetainedResult = {
        scope_hash: write.scope_hash,
        retention: write.retention,
        bytes: write.bytes,
        last_read_at: stored?.last_read_at ?? nowIso,
        validated_at: write.validated_at,
      };
      const evicted = chooseEvictions(
        [
          ...retained.filter((row) => row.scope_hash !== input.scopeHash),
          updatedRetained,
        ],
        input.pinned(),
        input.limits
      );
      const writes = Promise.all([
        upsertSnapshot(tx, write, nowIso),
        touchScopeMeta(tx, input, deps.env.now),
        deleteEvictedResults(tx, evicted),
      ]);
      schedulePipelinedCommit(tx);
      await writes;
      applied = true;
    });
    if (applied) deps.bus.emit(SNAPSHOT_TABLES);
  });
  return applied ? 'applied' : 'stale';
}

export async function denyScope(
  deps: SnapshotDeps,
  args: {
    readonly scopeHash: string;
    readonly queryName: string;
    readonly kind: SnapshotKind;
  }
): Promise<void> {
  const nowIso = deps.env.now().toISOString();
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      const existing = await readSnapshotRow(tx, args.scopeHash);
      if (existing?.state === 'denied') return;
      const writes = Promise.all([
        upsertSnapshot(
          tx,
          deniedSnapshotWrite({
            scope: args.scopeHash,
            queryName: args.queryName,
            kind: args.kind,
          }),
          nowIso
        ),
        tx.run(sql`
          UPDATE sync_engine_scope_meta
          SET deleted_at = ${nowIso}, updated_at = ${nowIso}
          WHERE scope_hash = ${args.scopeHash} AND deleted_at IS NULL
        `),
      ]);
      schedulePipelinedCommit(tx);
      await writes;
    });
    deps.bus.emit(SNAPSHOT_TABLES);
  });
}
