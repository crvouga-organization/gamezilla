// @sql-vendor-ok

import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, {
  bulk,
  ident,
  join,
  rebindSql,
  unsafe,
} from '@platform/sql-shared/sql';
import { querySqlChunks } from '@platform/sql-shared/sql-batches';

import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';

import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  MAX_SQLITE_VARS,
  type MergeGroup,
  planGroups,
} from '@platform/sync-engine-wire-client/merge-plan';
import type {
  EntityTables,
  MergeTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { MutationRegistrySource } from './framework-options';
import type { Held } from './scope-progress';

type Prepared = {
  readonly columns: readonly string[];
  readonly groups: MergeGroup[];
};
export type PreparedTables = ReadonlyMap<string, Prepared>;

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
const foregroundWrites = new WeakMap<object, Set<Promise<unknown>>>();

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

export function trackForegroundWrite(
  db: SqlClient,
  write: Promise<unknown>
): void {
  const key = resolveDbCacheKey(db);
  let writes = foregroundWrites.get(key);
  if (!writes) {
    writes = new Set();
    foregroundWrites.set(key, writes);
  }
  writes.add(write);
  const finished = () => writes.delete(write);
  void write.then(finished, finished);
}

export function pendingForegroundWrites(db: SqlClient) {
  const writes = foregroundWrites.get(resolveDbCacheKey(db));
  return writes?.size ? Promise.allSettled(writes) : undefined;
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

function statementForGroup(
  table: string,
  cols: readonly string[],
  bindings: MergeGroup['chunks'][number],
  keepHeldRows: boolean
) {
  assertTableName(table);
  assert.ok(cols.includes('id'), `${table}: id required`);
  assert.positiveInteger(cols.length, 'upsert requires columns');
  const rowCount = bindings.length / cols.length;
  assert.positiveInteger(rowCount, 'upsert requires complete rows');
  const data = Array.from({ length: rowCount }, (_, index) =>
    bindings.slice(index * cols.length, (index + 1) * cols.length)
  );
  const colIdents = cols.map((c) => ident(c));
  const values = cols.filter((c) => c !== 'id');
  if (!values.length || keepHeldRows)
    return sql`
    INSERT INTO ${ident(table)} (${join(colIdents)})
    VALUES ${bulk(data)}
    ON CONFLICT (id) DO NOTHING
  `;
  const assignments = values.map(
    (c) => sql`${ident(c)} = excluded.${ident(c)}`
  );
  const differences = values.map(
    (c) => sql`${ident(table)}.${ident(c)} IS NOT excluded.${ident(c)}`
  );

  return sql`
    INSERT INTO ${ident(table)} (${join(colIdents)})
    VALUES ${bulk(data)}
    ON CONFLICT (id) DO UPDATE SET ${join(assignments)}
    WHERE ${join(differences, ' OR ')}
  `;
}

async function executeGroups(
  tx: SqlClient,
  table: string,
  groups: readonly MergeGroup[],
  keepHeldRows: boolean
): Promise<boolean> {
  const pending: Promise<{ readonly changes: number }>[] = [];
  for (const { cols, chunks } of groups) {
    let template: ReturnType<typeof statementForGroup> | undefined;
    for (const bindings of chunks) {
      const statement =
        template?.values.length === bindings.length
          ? rebindSql(template, bindings)
          : statementForGroup(table, cols, bindings, keepHeldRows);
      template = statement;
      pending.push(tx.run(statement));
    }
  }
  return (await Promise.all(pending)).some((result) => result.changes > 0);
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
  const groups = planGroups({
    rows,
    localCols,
    nowIso: env.now().toISOString(),
    table,
    skipInvalidIds: args.skipInvalidIds === true,
  });
  return executeGroups(tx, table, groups, args.keepHeldRows === true);
}

const FILLED_COLUMNS = new Set(['id', 'created_at', 'updated_at']);

function validRowIdOf(row: QueryRow): string[] {
  const id = row['id'];
  return isValidRowId(id) ? [id] : [];
}

function hasOnly(row: QueryRow, columns: readonly string[]): boolean {
  return Object.keys(row).every((column) => columns.includes(column));
}

export class IncompleteRowImageError extends Error {
  override readonly name = 'IncompleteRowImageError';
}

export async function assertUsableRowImages(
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
    if (!isValidRowId(id) || (held.has(id) && hasOnly(row, cols))) continue;
    const missing = required.filter((c) => !Object.hasOwn(row, c));
    throw new IncompleteRowImageError(
      `${table} ${id}: ${held.has(id) ? 'row' : 'new row'} image lacks ${missing.join(', ')}`
    );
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
  readonly prepared?: PreparedTables | undefined;
  readonly tableCols?: ReadonlyMap<string, readonly string[]>;
}): Promise<void>[] {
  const { tx, env, tables, changed, skipInvalidIds, tableCols } = args;
  return Object.entries(tables).flatMap(([table, rows]) => {
    if (rows.length === 0) return [];
    const localCols = tableCols?.get(table);
    const ready = args.prepared?.get(table);
    const write =
      ready && ready.columns === localCols
        ? executeGroups(tx, table, ready.groups, args.keepHeldRows === true)
        : mergeTable({
            tx,
            table,
            rows,
            env,
            ...(skipInvalidIds === true ? { skipInvalidIds: true } : {}),
            ...(args.keepHeldRows === true ? { keepHeldRows: true } : {}),
            ...(localCols === undefined ? {} : { localCols }),
          });
    return [
      write.then((wrote) => {
        if (wrote) changed.add(table);
      }),
    ];
  });
}

export type MergeFullInput = {
  readonly scopeHash: string;
  readonly queryName?: string;
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows?: boolean;
  readonly hash: string;
  readonly stamp?: string | undefined;
  readonly askedFrom?: string | undefined;
  readonly bookmark?: string | undefined;
  readonly tables: MergeTables;
  readonly isCurrent?: () => boolean;
  readonly onRebasedPending?: () => void;
  readonly mergePhase?: 'apply' | 'finish';
  readonly rowOffset?: number;
  readonly rowLimit?: number;
};

export type LocalMergeInput = Omit<MergeFullInput, 'tables'> & {
  readonly tables: EntityTables;
};

export type MergeApplierDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly bus: TableChangeBus;
  readonly clientId: string;
};
