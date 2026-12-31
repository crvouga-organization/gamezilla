// @sql-vendor-ok

import { normalizeSqliteType } from '@platform/db-schema-shared/type-map';
import type {
  CatalogHazard,
  IntrospectedCatalog,
  IntrospectedColumn,
  IntrospectedIndex,
  IntrospectedTable,
} from '@platform/db-schema-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { raw } from '@platform/sql-shared/sql';
import { tableDdlHazards } from './table-ddl-hazards';

type BatchedColumnRow = {
  readonly table_name: string;
  readonly is_strict: number;
  readonly name: string;
  readonly type: string;
  readonly is_notnull: number;
  readonly pk: number;
};

type BatchedRelationRow = {
  readonly kind: string;
  readonly table_name: string;
  readonly name: string;
  readonly column_name: string | null;
  readonly is_unique: number;
  readonly is_partial: number;
  readonly ddl: string | null;
};

const ALL_COLUMNS_SQL = raw<BatchedColumnRow>(
  `SELECT m.name AS table_name, m.strict AS is_strict, ti.name, ti.type, ti."notnull" AS is_notnull, ti.pk
   FROM pragma_table_list AS m
   JOIN pragma_table_info(m.name, m.schema) AS ti
   WHERE m.schema = 'main' AND m.type != 'view' AND m.name NOT LIKE 'sqlite_%'
   ORDER BY m.name, ti.cid`
);

const INDEXES_AND_HAZARD_SOURCES_SQL = raw<BatchedRelationRow>(
  `SELECT 'index' AS kind, m.name AS table_name, il.name AS name, ii.name AS column_name,
          il."unique" AS is_unique, il.partial AS is_partial, NULL AS ddl, ii.seqno AS seqno
   FROM sqlite_master AS m
   JOIN pragma_index_list(m.name) AS il
   JOIN pragma_index_info(il.name) AS ii
   WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND il.origin != 'pk'
   UNION ALL
   SELECT type, tbl_name, name, NULL, 0, 0, CASE WHEN type = 'table' THEN sql END, 0
   FROM sqlite_master
   WHERE type IN ('table', 'trigger') AND name NOT LIKE 'sqlite_%'
   ORDER BY table_name, name, seqno`
);

function toIntrospectedColumn(row: BatchedColumnRow): IntrospectedColumn {
  const physical = normalizeSqliteType(row.type) ?? row.type.toUpperCase();
  const strictPrimaryKey = row.pk > 0 && row.is_strict === 1;
  return {
    name: row.name,
    type: physical,
    physical,
    nullable: !strictPrimaryKey && row.is_notnull === 0,
    isPrimaryKey: row.pk > 0,
  };
}

type CollectedTables = {
  readonly allTableNames: Set<string>;
  readonly columnsByTable: Map<string, IntrospectedColumn[]>;
  readonly looseTables: Set<string>;
};

function collectTables(
  rows: readonly BatchedColumnRow[],
  inspect?: ReadonlySet<string>
): CollectedTables {
  const allTableNames = new Set<string>();
  const columnsByTable = new Map<string, IntrospectedColumn[]>();
  const looseTables = new Set<string>();
  for (const row of rows) {
    allTableNames.add(row.table_name);
    if (inspect !== undefined && !inspect.has(row.table_name)) continue;
    const cols = columnsByTable.get(row.table_name) ?? [];
    cols.push(toIntrospectedColumn(row));
    columnsByTable.set(row.table_name, cols);
    if (row.is_strict !== 1) looseTables.add(row.table_name);
  }
  return { allTableNames, columnsByTable, looseTables };
}

function collectHazards(
  rows: readonly BatchedRelationRow[],
  collected: CollectedTables
): Map<string, CatalogHazard[]> {
  const hazards = new Map<string, CatalogHazard[]>();
  const add = (table: string, found: readonly CatalogHazard[]): void => {
    if (!collected.columnsByTable.has(table) || found.length === 0) return;
    hazards.set(table, [...(hazards.get(table) ?? []), ...found]);
  };
  for (const table of collected.looseTables) {
    add(table, [{ kind: 'not_strict' }]);
  }
  for (const row of rows) {
    if (row.kind === 'trigger') {
      add(row.table_name, [{ kind: 'trigger', name: row.name }]);
      continue;
    }
    if (row.kind !== 'table') continue;
    add(row.table_name, tableDdlHazards(row.ddl ?? ''));
  }
  return hazards;
}

function toIntrospectedTables(
  collected: CollectedTables,
  hazards: ReadonlyMap<string, readonly CatalogHazard[]>
): Map<string, IntrospectedTable> {
  const tables = new Map<string, IntrospectedTable>();
  for (const [name, columns] of collected.columnsByTable) {
    const found = hazards.get(name);
    tables.set(
      name,
      found === undefined
        ? { name, columns }
        : { name, columns, hazards: found }
    );
  }
  return tables;
}

function collectIndexes(
  rows: readonly BatchedRelationRow[],
  inspect?: ReadonlySet<string>
): IntrospectedIndex[] {
  const grouped = new Map<
    string,
    {
      name: string;
      table: string;
      columns: string[];
      fullUniqueKey: boolean;
      unique: boolean;
      partial: boolean;
    }
  >();
  for (const row of rows) {
    if (row.kind !== 'index' || row.column_name === null) continue;
    if (inspect !== undefined && !inspect.has(row.table_name)) continue;
    const key = `${row.table_name}\0${row.name}`;
    const existing = grouped.get(key);
    if (existing !== undefined) {
      existing.columns.push(row.column_name);
    } else {
      grouped.set(key, {
        name: row.name,
        table: row.table_name,
        columns: [row.column_name],
        fullUniqueKey: row.is_unique === 1 && row.is_partial === 0,
        unique: row.is_unique === 1,
        partial: row.is_partial === 1,
      });
    }
  }
  return [...grouped.values()];
}

export function sliceSqliteCatalog(
  catalog: IntrospectedCatalog,
  inspect: ReadonlySet<string>
): IntrospectedCatalog {
  const tables = new Map<string, IntrospectedTable>();
  for (const name of inspect) {
    const table = catalog.tables.get(name);
    if (table !== undefined) tables.set(name, table);
  }
  return {
    tables,
    indexes: catalog.indexes.filter((ix) => inspect.has(ix.table)),
    allTableNames: catalog.allTableNames,
  };
}

export async function readSqliteTableNames(
  client: SqlClient
): Promise<Set<string>> {
  const rows = await client.query<{ name: string }>(
    raw(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
  );
  return new Set(rows.map((row) => row.name));
}

export async function readSqliteCatalog(
  client: SqlClient,
  inspect?: ReadonlySet<string>
): Promise<IntrospectedCatalog> {
  const colRows = await client.query<BatchedColumnRow>(ALL_COLUMNS_SQL);
  const collected = collectTables(colRows, inspect);
  const { allTableNames } = collected;
  if (collected.columnsByTable.size === 0) {
    return { tables: new Map(), indexes: [], allTableNames };
  }
  const rows = await client.query<BatchedRelationRow>(
    INDEXES_AND_HAZARD_SOURCES_SQL
  );
  return {
    tables: toIntrospectedTables(collected, collectHazards(rows, collected)),
    indexes: collectIndexes(rows, inspect),
    allTableNames,
  };
}
