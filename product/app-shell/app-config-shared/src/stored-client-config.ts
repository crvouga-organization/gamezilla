import { assert } from '@platform/assert-shared/singleton';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { join } from '@platform/sql-shared/sql';

type Row = Record<string, unknown>;

export type StoredConfigReader = {
  readonly query: <T extends Row>(query: Sql<T>) => Promise<Row[]>;
};

type KeptValues = ReadonlyMap<string, unknown>;

export const MOST_KEPT_CONFIG_VALUES = 64;

const NOTHING_KEPT: KeptValues = new Map();
const keptByDatabase = new WeakMap<object, KeptValues>();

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

function restored(rows: readonly Row[], kept: KeptValues): readonly Row[] {
  return rows.map(({ version, value, ...row }) => {
    assert.nonEmptyString(version, 'a stored setting has a version');
    return {
      ...row,
      version,
      value: kept.has(version) ? kept.get(version) : frozen(value),
    };
  });
}

function keptWith(kept: KeptValues, rows: readonly Row[]): KeptValues {
  const all = new Map(kept);
  for (const row of rows) {
    const version = String(row['version']);
    all.delete(version);
    all.set(version, row['value']);
  }
  const latest = new Map([...all].slice(-MOST_KEPT_CONFIG_VALUES));
  assert.ok(
    latest.size <= MOST_KEPT_CONFIG_VALUES,
    'only the latest settings are kept'
  );
  return latest;
}

async function readChangedConfig(
  db: StoredConfigReader,
  database: object,
  ids: readonly string[] | undefined
): Promise<readonly Row[]> {
  const kept = keptByDatabase.get(database) ?? NOTHING_KEPT;
  const rows = restored(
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
  keptByDatabase.set(
    database,
    keptWith(keptByDatabase.get(database) ?? NOTHING_KEPT, rows)
  );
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
