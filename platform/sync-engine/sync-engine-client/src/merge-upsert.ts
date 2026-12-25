// @sql-vendor-ok

import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk, ident, join, unsafe } from '@pkgs/sql-root-shared-ts/sql';
import { querySqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';

import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { sqliteWireValue } from '@pkgs/sync-engine-shared-ts/sqlite-wire-value';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

const MAX_SQLITE_VARS = 999;

const TABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertTableName(table: string): void {
  assert.ok(TABLE_NAME_RE.test(table), `bad table: ${table}`);
}

function isValidTableName(table: string): boolean {
  return TABLE_NAME_RE.test(table);
}

function isValidRowId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0;
}

const pragmaCache = new WeakMap<object, Map<string, readonly string[]>>();
const txParentDb = new WeakMap<object, object>();

export function bindTxToDb(tx: object, db: object): void {
  if (tx !== db) txParentDb.set(tx, db);
}

export function resolveDbCacheKey(tx: object): object {
  let current = tx;
  for (let depth = 0; depth < 8; depth += 1) {
    const parent = txParentDb.get(current);
    if (parent === undefined) break;
    current = parent;
  }
  return current;
}

export function invalidateTableColumnsCache(db: object): void {
  pragmaCache.delete(resolveDbCacheKey(db));
}

export async function prefetchTableColumns(
  tx: SqlClient,
  tables: readonly string[]
): Promise<ReadonlyMap<string, readonly string[]>> {
  const unique = [...new Set(tables)];
  const result = new Map<string, readonly string[]>();
  const key = resolveDbCacheKey(tx);
  const byTable = pragmaCache.get(key);
  const missing: string[] = [];
  for (const table of unique) {
    const cached = byTable?.get(table);
    if (cached !== undefined) result.set(table, cached);
    else missing.push(table);
  }
  if (missing.length > 0) {
    const loaded = await Promise.all(
      missing.map(
        async (table) => [table, await tableColumns(tx, table)] as const
      )
    );
    for (const [table, cols] of loaded) result.set(table, cols);
  }
  return result;
}

async function tableColumns(
  tx: SqlClient,
  table: string
): Promise<readonly string[]> {
  assertTableName(table);
  const key = resolveDbCacheKey(tx);
  let byTable = pragmaCache.get(key);
  if (byTable === undefined) {
    byTable = new Map();
    pragmaCache.set(key, byTable);
  }
  const cached = byTable.get(table);
  if (cached !== undefined) return cached;
  const info = await tx.query(
    unsafe<{ name: string }>(`PRAGMA table_info("${table}")`)
  );
  const cols = info.map((c) => c.name);
  if (cols.length > 0) byTable.set(table, cols);
  return cols;
}

type ManagedDefaultsEnv = {
  readonly hasId: boolean;
  readonly hasCreatedAt: boolean;
  readonly hasUpdatedAt: boolean;
  readonly nowIso: string;
  readonly createId: MutationEnv['createId'];
};

function withManagedDefaults(
  row: QueryRow,
  managed: ManagedDefaultsEnv
): QueryRow {
  const needId = managed.hasId && row['id'] == null;
  const needCreated = managed.hasCreatedAt && row['created_at'] == null;
  const needUpdated = managed.hasUpdatedAt && row['updated_at'] == null;
  if (!needId && !needCreated && !needUpdated) return row;
  const filled: QueryRow = { ...row };
  if (needId) filled['id'] = managed.createId();
  if (needCreated) filled['created_at'] = managed.nowIso;
  if (needUpdated) filled['updated_at'] = managed.nowIso;
  return filled;
}

function sameRawKeyList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function intersectCols(
  filled: QueryRow,
  localCols: readonly string[]
): readonly string[] {
  return localCols.filter((c) => Object.hasOwn(filled, c));
}

function columnSignature(cols: readonly string[]): string {
  return cols.join('\0');
}

async function upsertRowsSameCols(args: {
  readonly tx: SqlClient;
  readonly table: string;
  readonly cols: readonly string[];
  readonly filledRows: readonly QueryRow[];
  readonly keepHeldRows?: boolean;
}): Promise<number> {
  const { tx, table, cols, filledRows } = args;
  if (filledRows.length === 0) return 0;
  assert.ok(cols.includes('id'), `${table}: id required`);

  const colIdents = cols.map((c) => ident(c));
  const values = cols.filter((c) => c !== 'id');
  const assignments = values.map(
    (c) => sql`${ident(c)} = excluded.${ident(c)}`
  );
  const differences = values.map(
    (c) => sql`${ident(table)}.${ident(c)} IS NOT excluded.${ident(c)}`
  );

  assert.positiveInteger(cols.length, `${table}: upsert requires columns`);
  const maxRows = Math.max(2, Math.floor(MAX_SQLITE_VARS / cols.length));
  assert.positiveInteger(
    maxRows,
    `${table}: upsert chunk size must be positive`
  );
  const chunkCount = Math.ceil(filledRows.length / maxRows);
  const pending: Promise<{ readonly changes: number }>[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = filledRows.slice(index * maxRows, (index + 1) * maxRows);
    const data = chunk.map((row) => cols.map((c) => sqliteWireValue(row[c])));
    if (assignments.length === 0 || args.keepHeldRows === true) {
      pending.push(
        tx.run(sql`
          INSERT INTO ${ident(table)} (${join(colIdents)})
          VALUES ${bulk(data)}
          ON CONFLICT (id) DO NOTHING
        `)
      );
      continue;
    }
    pending.push(
      tx.run(sql`
        INSERT INTO ${ident(table)} (${join(colIdents)})
        VALUES ${bulk(data)}
        ON CONFLICT (id) DO UPDATE SET ${join(assignments)}
        WHERE ${join(differences, ' OR ')}
      `)
    );
  }
  const results = await Promise.all(pending);
  return results.reduce((sum, result) => sum + result.changes, 0);
}

async function upsertRowsIntersect(args: {
  readonly tx: SqlClient;
  readonly table: string;
  readonly rows: readonly QueryRow[];
  readonly localCols: readonly string[];
  readonly env: MutationEnv;
  readonly skipInvalidIds?: boolean;
  readonly keepHeldRows?: boolean;
}): Promise<boolean> {
  const { tx, table, rows, localCols, env } = args;
  assertTableName(table);
  if (rows.length === 0) return false;
  const managed: ManagedDefaultsEnv = {
    hasId: localCols.includes('id'),
    hasCreatedAt: localCols.includes('created_at'),
    hasUpdatedAt: localCols.includes('updated_at'),
    nowIso: env.now().toISOString(),
    createId: env.createId,
  };
  const bySig = groupRowsForUpsert({
    rows,
    localCols,
    managed,
    table,
    skipInvalidIds: args.skipInvalidIds === true,
  });
  const counts = await Promise.all(
    [...bySig.values()].map((group) =>
      upsertRowsSameCols({
        tx,
        table,
        cols: group.cols,
        filledRows: group.rows,
        ...(args.keepHeldRows === true ? { keepHeldRows: true } : {}),
      })
    )
  );
  return counts.some((count) => count > 0);
}

function groupRowsForUpsert(args: {
  readonly rows: readonly QueryRow[];
  readonly localCols: readonly string[];
  readonly managed: ManagedDefaultsEnv;
  readonly table: string;
  readonly skipInvalidIds: boolean;
}) {
  const { rows, localCols, managed, table, skipInvalidIds } = args;
  const bySig = new Map<
    string,
    { cols: readonly string[]; rows: QueryRow[] }
  >();
  let prevRawKeys: string[] | null = null;
  let prevCols: readonly string[] = [];
  let prevSig = '';
  for (const row of rows) {
    if (!isValidRowId(row['id'])) {
      if (skipInvalidIds) continue;
      assert.fail(`${table}: row id required`);
    }
    const filled = withManagedDefaults(row, managed);
    const rawKeys = Object.keys(filled);
    if (prevRawKeys === null || !sameRawKeyList(rawKeys, prevRawKeys)) {
      prevRawKeys = rawKeys;
      prevCols = intersectCols(filled, localCols);
      prevSig = columnSignature(prevCols);
    }
    const group = bySig.get(prevSig);
    if (group === undefined) {
      assert.ok(prevCols.includes('id'), `${table}: id required`);
      bySig.set(prevSig, { cols: prevCols, rows: [filled] });
    } else {
      group.rows.push(filled);
    }
  }
  return bySig;
}

const FILLED_COLUMNS = new Set(['id', 'created_at', 'updated_at']);

function validRowIdOf(row: QueryRow): string[] {
  const id = row['id'];
  return isValidRowId(id) ? [id] : [];
}

export class IncompleteRowImageError extends Error {
  override readonly name = 'IncompleteRowImageError';
}

export async function assertCompleteNewRowImages(
  tx: SqlClient,
  table: string,
  rows: readonly QueryRow[]
): Promise<void> {
  const cols = await tableColumns(tx, table);
  if (cols.length === 0) return;
  const required = cols.filter((c) => !FILLED_COLUMNS.has(c));
  const partial = rows.filter(
    (row) =>
      isValidRowId(row['id']) &&
      required.some((column) => !Object.hasOwn(row, column))
  );
  const ids = [...new Set(partial.flatMap(validRowIdOf))];
  if (ids.length === 0) return;
  const found = await querySqlChunks(ids, MAX_SQLITE_VARS, (chunk) =>
    tx.query(sql<{ id: string }>`
      SELECT id FROM ${ident(table)}
      WHERE id IN (${join(chunk.map((id) => sql`${id}`))})
    `)
  );
  const held = new Set(found.map((row) => row.id));
  for (const row of partial) {
    const id = row['id'];
    if (!isValidRowId(id) || held.has(id)) continue;
    const missing = required.filter((c) => !Object.hasOwn(row, c));
    if (missing.length > 0) {
      throw new IncompleteRowImageError(
        `${table} ${id}: new row image lacks ${missing.join(', ')}`
      );
    }
  }
}

function mergeTable(args: {
  readonly tx: SqlClient;
  readonly table: string;
  readonly rows: readonly QueryRow[];
  readonly env: MutationEnv;
  readonly skipInvalidIds?: boolean;
  readonly keepHeldRows?: boolean;
  readonly localCols?: readonly string[];
}): Promise<boolean> {
  const cols =
    args.localCols ??
    pragmaCache.get(resolveDbCacheKey(args.tx))?.get(args.table);
  if (cols !== undefined) {
    if (cols.length === 0) return Promise.resolve(false);
    return upsertRowsIntersect({
      tx: args.tx,
      table: args.table,
      rows: args.rows,
      localCols: cols,
      env: args.env,
      ...(args.skipInvalidIds === true ? { skipInvalidIds: true } : {}),
      ...(args.keepHeldRows === true ? { keepHeldRows: true } : {}),
    });
  }
  return tableColumns(args.tx, args.table).then((loaded) => {
    if (loaded.length === 0) return false;
    return upsertRowsIntersect({
      tx: args.tx,
      table: args.table,
      rows: args.rows,
      localCols: loaded,
      env: args.env,
      ...(args.skipInvalidIds === true ? { skipInvalidIds: true } : {}),
      ...(args.keepHeldRows === true ? { keepHeldRows: true } : {}),
    });
  });
}

function filterDeviceOwnedRows(
  deviceId: string,
  rows: readonly QueryRow[]
): readonly QueryRow[] {
  if (rows.length === 0) return rows;
  const sample = rows[0];
  if (sample === undefined || !('device_id' in sample)) return rows;
  return rows.filter((row) => {
    const owner = row['device_id'];
    return typeof owner !== 'string' || owner === deviceId;
  });
}

export function filterRowImageTables(
  deviceId: string,
  tables: Readonly<Record<string, readonly QueryRow[]>>
): {
  readonly filtered: Readonly<Record<string, readonly QueryRow[]>>;
  readonly nonEmptyEntries: readonly (readonly [string, readonly QueryRow[]])[];
} {
  const filtered: Record<string, readonly QueryRow[]> = {};
  const nonEmptyEntries: Array<[string, readonly QueryRow[]]> = [];
  for (const [table, rows] of Object.entries(tables)) {
    if (!isValidTableName(table)) continue;
    const owned = filterDeviceOwnedRows(deviceId, rows);
    filtered[table] = owned;
    if (owned.length > 0) nonEmptyEntries.push([table, owned]);
  }
  return { filtered, nonEmptyEntries };
}

export function startMergeTables(args: {
  readonly tx: SqlClient;
  readonly env: MutationEnv;
  readonly tables: Readonly<Record<string, readonly QueryRow[]>>;
  readonly changed: Set<string>;
  readonly skipInvalidIds?: boolean;
  readonly keepHeldRows?: boolean;
  readonly tableCols?: ReadonlyMap<string, readonly string[]>;
}): Promise<void>[] {
  const { tx, env, tables, changed, skipInvalidIds, tableCols } = args;
  return Object.entries(tables).flatMap(([table, rows]) => {
    if (rows.length === 0) return [];
    const localCols = tableCols?.get(table);
    return [
      mergeTable({
        tx,
        table,
        rows,
        env,
        ...(skipInvalidIds === true ? { skipInvalidIds: true } : {}),
        ...(args.keepHeldRows === true ? { keepHeldRows: true } : {}),
        ...(localCols === undefined ? {} : { localCols }),
      }).then((wrote) => {
        if (wrote) changed.add(table);
      }),
    ];
  });
}
