// @sql-vendor-ok

import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, ident, join, Sql, unsafe } from '@platform/sql-shared/sql';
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

type RowKey = readonly string[];

type Bindings = MergeGroup['chunks'][number];

type GiveWay = (bindings: Bindings) => readonly Sql<unknown>[];

async function readRowKeys(
  tx: SqlClient,
  table: string
): Promise<readonly RowKey[]> {
  const columns = await tx.query(
    unsafe<{ readonly key_name: string; readonly column_name: string }>(`
      SELECT il.name AS key_name, ii.name AS column_name
      FROM pragma_index_list('${table}') AS il
      JOIN pragma_index_info(il.name) AS ii
      WHERE il."unique" = 1 AND il.partial = 0 AND il.origin <> 'pk'
      ORDER BY il.name, ii.seqno
    `)
  );
  const keys = new Map<string, string[]>();
  for (const { key_name: name, column_name: column } of columns)
    keys.set(name, [...(keys.get(name) ?? []), column]);
  return [...keys.values()];
}

function giveWayFor(
  table: string,
  key: RowKey,
  coming: readonly Bindings[]
): readonly Sql<unknown>[] {
  const claimed = sql`
    WITH coming (${join(['id', ...key].map((column) => ident(column)))})
    AS (VALUES ${bulk(coming)})
    SELECT held.id FROM coming CROSS JOIN ${ident(table)} AS held
    WHERE ${join(
      key.map((column) => sql`held.${ident(column)} = coming.${ident(column)}`),
      ' AND '
    )}
  `;
  return [
    sql`
      DELETE FROM ${ident(table)}
      WHERE id IN (${claimed} AND held.id NOT IN (SELECT id FROM coming))
    `,
    sql`
      UPDATE ${ident(table)}
      SET ${join(key.map((column) => sql`${ident(column)} = NULL`))}
      WHERE id IN (${claimed} AND held.id <> coming.id)
    `,
  ];
}

function giveWayOverOneKey(
  table: string,
  key: RowKey,
  cols: readonly string[]
): GiveWay {
  const width = cols.length;
  const picked = ['id', ...key].map((column) => cols.indexOf(column));
  let previous: readonly Sql<unknown>[] = [];
  return (bindings) => {
    assert.positive(width, 'rows that give way have columns');
    const coming: Bindings[] = [];
    const rows = bindings.length / width;
    for (let row = 0; row < rows; row += 1)
      coming.push(picked.map((at) => bindings[row * width + at] ?? null));
    const values = coming.flat();
    previous =
      previous[0]?.values.length === values.length
        ? previous.map((statement) => Sql.rebind(statement, values))
        : giveWayFor(table, key, coming);
    return previous;
  };
}

function rowsGiveWay(
  table: string,
  keys: readonly RowKey[],
  cols: readonly string[]
): GiveWay {
  const whole = keys
    .filter((key) => key.every((column) => cols.includes(column)))
    .map((key) => giveWayOverOneKey(table, key, cols));
  return (bindings) => whole.flatMap((giveWay) => giveWay(bindings));
}

type Prepared = {
  readonly columns: readonly string[];
  readonly groups: MergeGroup[];
};
export type PreparedTables = ReadonlyMap<string, Prepared>;

export type TableShape = {
  readonly columns: readonly string[];
  readonly keys: readonly RowKey[];
};
export type TableShapes = ReadonlyMap<string, TableShape>;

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

const shapeCache = new WeakMap<object, Map<string, TableShape>>();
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

export function invalidateTableShapes(db: object): void {
  shapeCache.delete(resolveDbCacheKey(db));
}

export async function prefetchTableShapes(
  tx: SqlClient,
  tables: readonly string[]
): Promise<TableShapes> {
  const unique = [...new Set(tables)];
  const result = new Map<string, TableShape>();
  const key = resolveDbCacheKey(tx);
  const byTable = shapeCache.get(key);
  const missing: string[] = [];
  for (const table of unique) {
    const cached = byTable?.get(table);
    if (cached !== undefined) result.set(table, cached);
    else missing.push(table);
  }
  if (missing.length > 0) {
    const loaded = await Promise.all(
      missing.map(
        async (table) => [table, await tableShape(tx, table)] as const
      )
    );
    for (const [table, shape] of loaded) result.set(table, shape);
  }
  return result;
}

async function tableShape(tx: SqlClient, table: string): Promise<TableShape> {
  assertTableName(table);
  const key = resolveDbCacheKey(tx);
  let byTable = shapeCache.get(key);
  if (byTable === undefined) {
    byTable = new Map();
    shapeCache.set(key, byTable);
  }
  const cached = byTable.get(table);
  if (cached !== undefined) return cached;
  const [info, keys] = await Promise.all([
    tx.query(unsafe<{ name: string }>(`PRAGMA table_info("${table}")`)),
    readRowKeys(tx, table),
  ]);
  const shape = { columns: info.map((c) => c.name), keys };
  if (shape.columns.length > 0) byTable.set(table, shape);
  return shape;
}

function statementForGroup(
  table: string,
  { cols, leftOut }: Pick<MergeGroup, 'cols' | 'leftOut'>,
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
  const values = cols.filter((c) => c !== 'id' && !leftOut.includes(c));
  if (!values.length || keepHeldRows)
    return sql`
    INSERT INTO ${ident(table)} (${join(colIdents)})
    VALUES ${bulk(data)}
    ON CONFLICT DO NOTHING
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

async function executeGroups(args: {
  readonly tx: SqlClient;
  readonly table: string;
  readonly groups: readonly MergeGroup[];
  readonly keys: readonly RowKey[];
  readonly keepHeldRows: boolean;
}): Promise<boolean> {
  const { tx, table, groups, keys, keepHeldRows } = args;
  const pending: Promise<{ readonly changes: number }>[] = [];
  for (const group of groups) {
    const { cols, chunks } = group;
    const giveWay = rowsGiveWay(table, keepHeldRows ? [] : keys, cols);
    let template: ReturnType<typeof statementForGroup> | undefined;
    for (const bindings of chunks) {
      for (const statement of giveWay(bindings))
        pending.push(tx.run(statement));
      const statement =
        template?.values.length === bindings.length
          ? Sql.rebind(template, bindings)
          : statementForGroup(table, group, bindings, keepHeldRows);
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
  readonly shape: TableShape;
  readonly env: MutationEnv;
  readonly skipInvalidIds?: boolean;
  readonly keepHeldRows?: boolean;
}): Promise<boolean> {
  const { tx, table, rows, shape, env } = args;
  assertTableName(table);
  if (rows.length === 0) return false;
  const groups = planGroups({
    rows,
    localCols: shape.columns,
    nowIso: env.now().toISOString(),
    table,
    skipInvalidIds: args.skipInvalidIds === true,
  });
  return executeGroups({
    tx,
    table,
    groups,
    keys: shape.keys,
    keepHeldRows: args.keepHeldRows === true,
  });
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
  const { columns } = await tableShape(tx, table);
  if (columns.length === 0) return;
  const required = columns.filter((c) => !FILLED_COLUMNS.has(c));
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
    if (!isValidRowId(id) || (held.has(id) && hasOnly(row, columns))) continue;
    const missing = required.filter((c) => !Object.hasOwn(row, c));
    throw new IncompleteRowImageError(
      `${table} ${id}: ${held.has(id) ? 'row' : 'new row'} image lacks ${missing.join(', ')}`
    );
  }
}

type TableMerge = {
  readonly tx: SqlClient;
  readonly table: string;
  readonly rows: readonly QueryRow[];
  readonly env: MutationEnv;
  readonly skipInvalidIds?: boolean;
  readonly keepHeldRows?: boolean;
};

function mergeInto(args: TableMerge, shape: TableShape): Promise<boolean> {
  if (shape.columns.length === 0) return Promise.resolve(false);
  return upsertRowsIntersect({ ...args, shape });
}

function mergeTable(
  args: TableMerge,
  known: TableShape | undefined
): Promise<boolean> {
  const shape =
    known ?? shapeCache.get(resolveDbCacheKey(args.tx))?.get(args.table);
  if (shape !== undefined) return mergeInto(args, shape);
  return tableShape(args.tx, args.table).then((loaded) =>
    mergeInto(args, loaded)
  );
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
  readonly shapes?: TableShapes;
}): Promise<void>[] {
  const { tx, env, tables, changed, shapes } = args;
  const skipInvalidIds = args.skipInvalidIds === true;
  const keepHeldRows = args.keepHeldRows === true;
  return Object.entries(tables).flatMap(([table, rows]) => {
    if (rows.length === 0) return [];
    const shape = shapes?.get(table);
    const ready = args.prepared?.get(table);
    const write =
      ready && shape && ready.columns === shape.columns
        ? executeGroups({
            tx,
            table,
            groups: ready.groups,
            keys: shape.keys,
            keepHeldRows,
          })
        : mergeTable(
            { tx, table, rows, env, skipInvalidIds, keepHeldRows },
            shape
          );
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
