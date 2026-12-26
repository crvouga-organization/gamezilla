import { assert } from '@platform/assert-shared/singleton';
import { appendFileSync } from 'node:fs';
function dbg3515(msg: string): void { try { appendFileSync('/var/tmp/opencode/dbg3515.log', msg + '\n'); } catch {} }
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident, join } from '@platform/sql-shared/sql';
import { querySqlChunks } from '@platform/sql-shared/sql-batches';
import { SYNC_ENGINE_OPTIMISTIC_PEER_ROWS } from '@platform/sync-engine-shared/tables';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { resolveDbCacheKey } from './merge-upsert';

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
  // TEMP-DEBUG-3515
  dbg3515('DBG healOrphansForTable ' + JSON.stringify({ table, present: [...present], markers, pendingIds: [...pendingIds], confirmed, orphans }));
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
  return changed;
}

async function loadMarkedRowsForTable(
  tx: SqlClient,
  table: string
): Promise<QueryRow[]> {
  const markers = await tx.query(sql<{ row_id: string }>`
    SELECT row_id FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE table_name = ${table}
      AND deleted_at IS NULL
  `);
  if (markers.length === 0) return [];
  const markedIds = markers.map((marker) => marker.row_id);
  return querySqlChunks(markedIds, Math.max(2, MAX_SQLITE_VARS - 1), (chunk) =>
    tx.query(sql<QueryRow>`
        SELECT * FROM ${ident(table)}
        WHERE id IN (${join(chunk.map((id) => sql`${id}`))})
      `)
  );
}

export async function reconcileOptimisticPeerMarkers(
  tx: SqlClient,
  nowIso: string
): Promise<readonly string[]> {
  if (!(await hasActivePeerMarkers(tx))) return [];

  const tables = await tx.query(sql<{ table_name: string }>`
    SELECT DISTINCT table_name FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
  `);
  const pendingIds = await loadPendingMutationIds(tx);
  const changed: string[] = [];
  for (const row of tables) {
    const table = row.table_name;
    const marked = await loadMarkedRowsForTable(tx, table);
    if (await healOrphansForTable(tx, table, marked, { nowIso, pendingIds })) {
      if (!changed.includes(table)) changed.push(table);
    }
  }
  return changed;
}

type Acknowledged = {
  readonly name: string;
  readonly optimistic_writes: number | string | null;
};

export async function readTablesAtRisk(
  db: SqlClient,
  mutationIds: readonly string[],
  startedByApp: (name: string) => boolean
): Promise<ReadonlySet<string> | null> {
  const acknowledged = await db.query(sql<Acknowledged>`
    SELECT name, optimistic_writes FROM sync_engine_mutations
    WHERE id IN (${join([...mutationIds])})
  `);
  if (acknowledged.length !== mutationIds.length) return null;
  let wrote = false;
  for (const mutation of acknowledged) {
    if (Number(mutation.optimistic_writes) === 1) wrote = true;
    else if (!startedByApp(mutation.name)) return null;
  }
  if (!wrote) return new Set();
  const rows = await db.query(sql<{ table_name: string }>`
    SELECT DISTINCT table_name FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
      OR mutation_id IN (${join([...mutationIds])})
      OR mutation_id IN (
        SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
      )
  `);
  return rows.length === 0 ? null : new Set(rows.map((row) => row.table_name));
}

export function peerEmptyProbe(db: object): () => void {
  const epoch = optimisticPeerEpoch(db);
  return () => markOptimisticPeerRowsEmptyIfUnchanged(db, epoch);
}
