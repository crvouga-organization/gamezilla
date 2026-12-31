import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident, join } from '@platform/sql-shared/sql';
import { SYNC_ENGINE_OPTIMISTIC_PEER_ROWS } from '@platform/sync-engine-shared/tables';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { MergeApplierDeps } from './merge-upsert';
import { resolveDbCacheKey } from './merge-upsert';
import { forgetBookmarks } from './scope-progress';

const MAX_SQLITE_VARS = 999;
const peerRowsEmpty = new WeakMap<object, boolean>();
const peerRowsEpoch = new WeakMap<object, number>();

function bumpPeerEpoch(key: object): number {
  const next = (peerRowsEpoch.get(key) ?? 0) + 1;
  peerRowsEpoch.set(key, next);
  return next;
}

function optimisticPeerEpoch(dbOrTx: object): number {
  return peerRowsEpoch.get(resolveDbCacheKey(dbOrTx)) ?? 0;
}

export function markOptimisticPeerRowsPresent(dbOrTx: object): void {
  const key = resolveDbCacheKey(dbOrTx);
  bumpPeerEpoch(key);
  peerRowsEmpty.set(key, false);
}

function markOptimisticPeerRowsEmptyIfUnchanged(
  dbOrTx: object,
  expectedEpoch: number
): void {
  const key = resolveDbCacheKey(dbOrTx);
  if ((peerRowsEpoch.get(key) ?? 0) !== expectedEpoch) return;
  peerRowsEmpty.set(key, true);
}

export function invalidateOptimisticPeerCache(db: object): void {
  const key = resolveDbCacheKey(db);
  bumpPeerEpoch(key);
  peerRowsEmpty.delete(key);
}

export function isOptimisticPeerCacheKnownEmpty(db: object): boolean {
  return peerRowsEmpty.get(resolveDbCacheKey(db)) === true;
}

export async function hasActivePeerMarkers(tx: SqlClient): Promise<boolean> {
  const key = resolveDbCacheKey(tx);
  if (peerRowsEmpty.get(key) === true) return false;
  const epoch = peerRowsEpoch.get(key) ?? 0;
  const hit = await tx.query(sql<{ hit: number }>`
    SELECT 1 AS hit FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
    LIMIT 1
  `);
  const present = hit.length > 0;
  if (present) {
    peerRowsEmpty.set(key, false);
  } else if ((peerRowsEpoch.get(key) ?? 0) === epoch) {
    peerRowsEmpty.set(key, true);
  }
  return present;
}

export async function hasUnprovenRows(db: SqlClient): Promise<boolean> {
  if (isOptimisticPeerCacheKnownEmpty(db)) return false;
  const [unproven] = await db.query(sql<{ hit: number }>`
    SELECT 1 AS hit FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
      AND (
        mutation_id IS NULL
        OR mutation_id NOT IN (
          SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
        )
      )
    LIMIT 1
  `);
  return unproven !== undefined;
}

export function createAckPeerEmptyProbe(
  db: object,
  clearedMutationIds: readonly string[]
): {
  readonly read: (tx: SqlClient) => Promise<void>;
  readonly commit: () => void;
} {
  const checkEmpty =
    clearedMutationIds.length > 0 && clearedMutationIds.length <= 200;
  let epoch = 0;
  let hasRemaining = true;
  return {
    async read(tx: SqlClient): Promise<void> {
      if (!checkEmpty) return;
      epoch = optimisticPeerEpoch(db);
      const hit = await tx.query(sql<{ hit: number }>`
        SELECT 1 AS hit FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
        WHERE deleted_at IS NULL
          AND (
            mutation_id IS NULL
            OR mutation_id NOT IN (${join(clearedMutationIds.map((id) => sql`${id}`))})
          )
        LIMIT 1
      `);
      hasRemaining = hit.length > 0;
    },
    commit(): void {
      if (checkEmpty && !hasRemaining) {
        markOptimisticPeerRowsEmptyIfUnchanged(db, epoch);
      }
    },
  };
}

function assertTableName(table: string): void {
  assert.ok(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table), `bad table: ${table}`);
}

function collectIds(rows: readonly QueryRow[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    const id = row['id'];
    if (typeof id === 'string' && id.length > 0) ids.push(id);
  }
  return ids;
}

export async function clearOptimisticPeerRows(
  tx: SqlClient,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  nowIso: string
): Promise<void> {
  if (peerRowsEmpty.get(resolveDbCacheKey(tx)) === true) return;
  const pending: Promise<void>[] = [];
  for (const [table, rows] of Object.entries(tables)) {
    assertTableName(table);
    const ids = collectIds(rows);
    if (ids.length === 0) continue;
    pending.push(softDeletePeerRowsChunked(tx, table, ids, nowIso));
  }
  if (pending.length > 0) await Promise.all(pending);
}

function collectPresentIds(rows: readonly QueryRow[]): Set<string> {
  const present = new Set<string>();
  for (const row of rows) {
    const id = row['id'];
    if (typeof id === 'string' && id.length > 0) present.add(id);
  }
  return present;
}

function partitionPeerMarkers(
  markers: readonly { row_id: string }[],
  present: Set<string>
): { confirmed: string[]; orphans: string[] } {
  const confirmed: string[] = [];
  const orphans: string[] = [];
  for (const marker of markers) {
    if (present.has(marker.row_id)) confirmed.push(marker.row_id);
    else orphans.push(marker.row_id);
  }
  return { confirmed, orphans };
}

async function softDeletePeerRowsChunked(
  tx: SqlClient,
  table: string,
  ids: readonly string[],
  nowIso: string
): Promise<void> {
  if (ids.length === 0) return;
  const chunkSize = Math.max(2, MAX_SQLITE_VARS - 1);
  assert.positiveInteger(
    chunkSize,
    'peer row delete chunk size must be positive'
  );
  const chunkCount = Math.ceil(ids.length / chunkSize);
  const pending: Promise<unknown>[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = ids.slice(index * chunkSize, (index + 1) * chunkSize);
    pending.push(
      tx.run(sql`
        UPDATE ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
        SET deleted_at = ${nowIso}, updated_at = ${nowIso}
        WHERE table_name = ${table}
          AND row_id IN (${join(chunk.map((id) => sql`${id}`))})
          AND deleted_at IS NULL
      `)
    );
  }
  await Promise.all(pending);
}

async function softDeleteOrphanRows(
  tx: SqlClient,
  table: string,
  orphans: readonly string[],
  nowIso: string
): Promise<void> {
  if (orphans.length === 0) return;
  const chunkSize = Math.max(2, MAX_SQLITE_VARS - 1);
  assert.positiveInteger(
    chunkSize,
    'orphan row delete chunk size must be positive'
  );
  const chunkCount = Math.ceil(orphans.length / chunkSize);
  const pending: Promise<unknown>[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = orphans.slice(index * chunkSize, (index + 1) * chunkSize);
    pending.push(
      tx.run(sql`
        UPDATE ${ident(table)}
        SET deleted_at = ${nowIso}
        WHERE id IN (${join(chunk.map((id) => sql`${id}`))})
          AND deleted_at IS NULL
      `),
      softDeletePeerRowsChunked(tx, table, chunk, nowIso)
    );
  }
  await Promise.all(pending);
}

async function loadPendingMutationIds(tx: SqlClient): Promise<Set<string>> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT id FROM sync_engine_mutations
    WHERE deleted_at IS NULL
  `);
  return new Set(rows.map((row) => row.id));
}

function markersWithoutPendingOwnWrites(
  markers: readonly { row_id: string; mutation_id: string | null }[],
  pendingIds: ReadonlySet<string>
): { row_id: string }[] {
  const out: { row_id: string }[] = [];
  for (const marker of markers) {
    const mutationId = marker.mutation_id;
    if (
      typeof mutationId === 'string' &&
      mutationId.length > 0 &&
      pendingIds.has(mutationId)
    ) {
      continue;
    }
    out.push({ row_id: marker.row_id });
  }
  return out;
}

async function healOrphansForTable(
  tx: SqlClient,
  table: string,
  rows: readonly QueryRow[],
  context: { readonly nowIso: string; readonly pendingIds: ReadonlySet<string> }
): Promise<boolean> {
  const { nowIso, pendingIds } = context;
  assertTableName(table);
  const present = collectPresentIds(rows);
  const markers = await tx.query(
    sql<{ row_id: string; mutation_id: string | null }>`
      SELECT row_id, mutation_id FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
      WHERE table_name = ${table}
        AND deleted_at IS NULL
    `
  );
  const healable = markersWithoutPendingOwnWrites(markers, pendingIds);
  const { confirmed, orphans } = partitionPeerMarkers(healable, present);
  await Promise.all([
    softDeletePeerRowsChunked(tx, table, confirmed, nowIso),
    softDeleteOrphanRows(tx, table, orphans, nowIso),
  ]);
  return orphans.length > 0;
}

export type PreloadedPeerHealing = {
  readonly hasMarkers?: boolean;
  readonly pendingIds?: ReadonlySet<string>;
};

export async function healOptimisticPeerOrphans(
  tx: SqlClient,
  snapshotTables: Readonly<Record<string, readonly QueryRow[]>>,
  nowIso: string,
  preloaded?: PreloadedPeerHealing
): Promise<readonly string[]> {
  if (preloaded?.hasMarkers === false) return [];
  if (preloaded?.hasMarkers !== true && !(await hasActivePeerMarkers(tx)))
    return [];

  const pendingIds =
    preloaded?.pendingIds ?? (await loadPendingMutationIds(tx));
  const entries = Object.entries(snapshotTables);
  const healed = await Promise.all(
    entries.map(async ([table, rows]) => ({
      table,
      changed: await healOrphansForTable(tx, table, rows, {
        nowIso,
        pendingIds,
      }),
    }))
  );
  const changed: string[] = [];
  for (const item of healed) {
    if (item.changed && !changed.includes(item.table)) changed.push(item.table);
  }
  if (changed.length > 0) await tx.run(forgetBookmarks());
  return changed;
}

type UnconfirmedRow = {
  readonly id: string;
  readonly table_name: string;
  readonly row_id: string;
  readonly updated_at: string;
};

async function readUnconfirmedRows(
  db: SqlClient
): Promise<readonly UnconfirmedRow[]> {
  if (isOptimisticPeerCacheKnownEmpty(db)) return [];
  return db.query(sql<UnconfirmedRow>`
    SELECT id, table_name, row_id, updated_at
    FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
      AND (
        mutation_id IS NULL
        OR mutation_id NOT IN (
          SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
        )
      )
  `);
}

function rowIdsByTable(
  rows: readonly UnconfirmedRow[]
): ReadonlyMap<string, readonly string[]> {
  const ids = new Map<string, string[]>();
  for (const { table_name: table, row_id: id } of rows) {
    const known = ids.get(table);
    if (known === undefined) ids.set(table, [id]);
    else known.push(id);
  }
  return ids;
}

async function dropUnconfirmedRows(
  db: SqlClient,
  unconfirmed: readonly UnconfirmedRow[],
  nowIso: string
): Promise<readonly string[]> {
  if (unconfirmed.length === 0) return [];
  const before = new Map(unconfirmed.map((row) => [row.id, row.updated_at]));
  const tables = await db.transaction(async (tx) => {
    const rows = await readUnconfirmedRows(tx);
    const left = rowIdsByTable(
      rows.filter((row) => before.get(row.id) === row.updated_at)
    );
    for (const [table, ids] of left) {
      assertTableName(table);
      await softDeleteOrphanRows(tx, table, ids, nowIso);
    }
    return [...left.keys()];
  });
  await hasActivePeerMarkers(db);
  return tables;
}

export async function noteUnconfirmedRows({
  db,
  bus,
  env,
}: Pick<MergeApplierDeps, 'db' | 'bus' | 'env'>): Promise<{
  readonly forget: (isSettled: (table: string) => boolean) => Promise<void>;
} | null> {
  const unconfirmed = await readUnconfirmedRows(db);
  if (unconfirmed.length === 0) return null;
  return {
    async forget(isSettled) {
      const nowIso = env.now().toISOString();
      const settled = unconfirmed.filter((row) => isSettled(row.table_name));
      const tables = await dropUnconfirmedRows(db, settled, nowIso);
      if (tables.length > 0) bus.emit(tables);
    },
  };
}

export function peerEmptyProbe(db: object): () => void {
  const epoch = optimisticPeerEpoch(db);
  return () => markOptimisticPeerRowsEmptyIfUnchanged(db, epoch);
}
