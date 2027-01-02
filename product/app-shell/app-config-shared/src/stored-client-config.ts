import { assert } from '@platform/assert-shared/singleton';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { join } from '@platform/sql-shared/sql';

type Row = Record<string, unknown>;
type VersionedRow = Row & { readonly version: string };

export type StoredConfigReader = {
  readonly query: <T extends Row>(query: Sql<T>) => Promise<Row[]>;
};

type KeptValues = ReadonlyMap<string, unknown>;

type DatabaseConfigCache = {
  readonly values: KeptValues;
  readonly snapshots: ReadonlyMap<string, readonly VersionedRow[]>;
};

export const MOST_KEPT_CONFIG_VALUES = 64;
const MOST_KEPT_SNAPSHOTS = 16;

const EMPTY_CACHE: DatabaseConfigCache = {
  values: new Map(),
  snapshots: new Map(),
};
const cacheByDatabase = new WeakMap<object, DatabaseConfigCache>();

function databaseOf(db: object): object | undefined {
  const scope: unknown = Reflect.get(db, 'dbScope');
  return typeof scope === 'object' && scope !== null ? scope : undefined;
}

function frozen(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  return JSON.parse(JSON.stringify(value), (_key, part: unknown) =>
    Object.freeze(part)
  );
}

function scopeKeyOf(ids: readonly string[] | undefined): string {
  return ids === undefined ? '*' : [...new Set(ids)].sort().join('\u0000');
}

function wanted(ids: readonly string[] | undefined): Sql<unknown> {
  return ids === undefined
    ? sql``
    : sql`WHERE id IN (${join(ids.map((id) => sql`${id}`))}) AND deleted_at IS NULL`;
}

function unlessKept(kept: KeptValues): Sql<unknown> {
  if (kept.size === 0) return sql`value`;
  const versions = join([...kept.keys()].map((version) => sql`${version}`));
  return sql`CASE WHEN version IN (${versions}) THEN NULL ELSE value END AS value`;
}

function restored(rows: readonly Row[], kept: KeptValues): VersionedRow[] {
  return rows.map(({ version, value, ...row }) => {
    assert.nonEmptyString(version, 'a stored setting has a version');
    return {
      ...row,
      version,
      value: kept.has(version) ? kept.get(version) : frozen(value),
    };
  });
}

function keptWith(kept: KeptValues, rows: readonly VersionedRow[]): KeptValues {
  const all = new Map(kept);
  for (const row of rows) {
    all.delete(row.version);
    all.set(row.version, row['value']);
  }
  const latest = new Map([...all].slice(-MOST_KEPT_CONFIG_VALUES));
  assert.ok(
    latest.size <= MOST_KEPT_CONFIG_VALUES,
    'only the latest settings are kept'
  );
  return latest;
}

function snapshotsWith(
  snapshots: ReadonlyMap<string, readonly VersionedRow[]>,
  key: string,
  rows: readonly VersionedRow[]
): ReadonlyMap<string, readonly VersionedRow[]> {
  const next = new Map(snapshots);
  next.delete(key);
  next.set(key, rows);
  return new Map([...next].slice(-MOST_KEPT_SNAPSHOTS));
}

function saveCache(
  database: object,
  scopeKey: string,
  rows: readonly VersionedRow[]
): void {
  const current = cacheByDatabase.get(database) ?? EMPTY_CACHE;
  cacheByDatabase.set(database, {
    values: keptWith(current.values, rows),
    snapshots: snapshotsWith(current.snapshots, scopeKey, rows),
  });
}

function byIdOrder(a: VersionedRow, b: VersionedRow): number {
  const left = String(a['id']);
  const right = String(b['id']);
  return left < right ? -1 : left > right ? 1 : 0;
}

function mergeDeltaSnapshot(
  snapshot: readonly VersionedRow[],
  changed: readonly VersionedRow[],
  totalCount: number
): readonly VersionedRow[] | null {
  if (changed.length === 0 && totalCount === snapshot.length) return snapshot;
  const byId = new Map(snapshot.map((row) => [String(row['id']), row]));
  let added = 0;
  for (const row of changed) {
    const id = String(row['id']);
    if (!byId.has(id)) added += 1;
    byId.set(id, row);
  }
  if (totalCount !== snapshot.length + added) return null;
  return [...byId.values()].sort(byIdOrder);
}

async function readDeltaConfig(
  db: StoredConfigReader,
  cache: DatabaseConfigCache,
  snapshot: readonly VersionedRow[],
  ids: readonly string[] | undefined
): Promise<readonly VersionedRow[] | null> {
  const versions = join(snapshot.map((row) => sql`${row.version}`));
  const raw = await db.query(sql<Row>`
    WITH settings AS (
      SELECT id, deleted_at, value,
        CAST(xmin AS TEXT) || ' ' || CAST(ctid AS TEXT) || ' ' ||
          COALESCE(CAST(updated_at AS TEXT), '') AS version
      FROM client_config ${wanted(ids)}
    )
    SELECT id, deleted_at, version, value
    FROM settings
    WHERE version NOT IN (${versions})
    UNION ALL
    SELECT '' AS id,
      (SELECT deleted_at FROM settings WHERE FALSE) AS deleted_at,
      CAST(COUNT(*) AS TEXT) AS version,
      (SELECT value FROM settings WHERE FALSE) AS value
    FROM settings
  `);
  const sentinel = raw.find((row) => row['id'] === '');
  if (sentinel === undefined) return null;
  const totalCount = Number(sentinel['version']);
  if (!Number.isSafeInteger(totalCount) || totalCount < 0) return null;
  const changed = restored(
    raw.filter((row) => row['id'] !== ''),
    cache.values
  );
  return mergeDeltaSnapshot(snapshot, changed, totalCount);
}

async function readFullConfig(
  db: StoredConfigReader,
  kept: KeptValues,
  ids: readonly string[] | undefined
): Promise<VersionedRow[]> {
  return restored(
    await db.query(sql<Row>`
      SELECT id, deleted_at, version, ${unlessKept(kept)}
      FROM (
        SELECT id, deleted_at, value,
          CAST(xmin AS TEXT) || ' ' || CAST(ctid AS TEXT) || ' ' ||
            COALESCE(CAST(updated_at AS TEXT), '') AS version
        FROM client_config ${wanted(ids)}
      ) AS settings
      ORDER BY id
    `),
    kept
  );
}

async function readChangedConfig(
  db: StoredConfigReader,
  database: object,
  ids: readonly string[] | undefined
): Promise<readonly Row[]> {
  const cache = cacheByDatabase.get(database) ?? EMPTY_CACHE;
  const scopeKey = scopeKeyOf(ids);
  const snapshot = cache.snapshots.get(scopeKey);
  const rows =
    snapshot !== undefined &&
    snapshot.length > 0 &&
    snapshot.length <= MOST_KEPT_CONFIG_VALUES
      ? ((await readDeltaConfig(db, cache, snapshot, ids)) ??
        (await readFullConfig(db, cache.values, ids)))
      : await readFullConfig(db, cache.values, ids);
  saveCache(database, scopeKey, rows);
  return rows.map(({ version: _version, ...row }) => row);
}

export async function readStoredClientConfig(
  db: StoredConfigReader,
  ids?: readonly string[]
): Promise<readonly Row[]> {
  assert.ok(ids?.length !== 0, 'a read of settings names at least one');
  const database = databaseOf(db);
  if (database !== undefined) return readChangedConfig(db, database, ids);
  return db.query(sql<Row>`
    SELECT id, value, deleted_at FROM client_config ${wanted(ids)} ORDER BY id
  `);
}
