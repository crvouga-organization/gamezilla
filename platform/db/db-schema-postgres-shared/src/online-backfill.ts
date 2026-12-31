import {
  findColumn,
  logicalTypeMatch,
} from '@platform/db-schema-shared/compatibility';
import type {
  IntrospectedCatalog,
  IntrospectedTable,
  Schema,
} from '@platform/db-schema-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql, { ident } from '@platform/sql-shared/sql';
import { readPostgresCatalogForTables } from './catalog';
import { BACKFILL_BATCH_ROWS } from './lock-budget';
import { lockTimeoutSql } from './locked-table-phase';

type Copy = { table: string; target: string; source: string };

function assertCopy(schema: Schema, catalog: IntrospectedCatalog, copy: Copy) {
  const { table, target, source } = copy;
  const current = catalog.tables.get(table);
  const type = schema._declared.tables[table]?.[target];
  if (!current || !type || current.hazards?.length)
    throw new Error(`Unsafe online copy table ${table}`);
  assertDestination(current, copy, schema._declared.release ?? 0);
  for (const name of [source, target]) {
    const col = findColumn(current, name);
    if (
      !col?.nullable ||
      col.isPrimaryKey ||
      !logicalTypeMatch(type.type, col.physical, 'postgres', type)
    )
      throw new Error(`Unexpected online copy column ${table}.${name}`);
  }
}

function assertDestination(
  current: IntrospectedTable,
  { source, target, table }: Copy,
  release: number
) {
  const to = findColumn(current, target);
  if (
    !to?.addedInRelease ||
    to.addedInRelease > release ||
    to.copySource !== source
  )
    throw new Error(`No matching expansion for ${table}.${target}`);
}

async function copyNextBatch(client: SqlClient, copy: Copy) {
  const table = ident(copy.table);
  const target = ident(copy.target);
  const source = ident(copy.source);
  return client.transaction(async (tx) => {
    await tx.run(lockTimeoutSql());
    await tx.run(sql`SET LOCAL statement_timeout = '10s'`);
    const result = await tx.run(sql`UPDATE ${table} SET ${target} = ${source}
      WHERE ${target} IS NULL AND ${source} IS NOT NULL AND id IN (
        SELECT id FROM ${table} WHERE ${target} IS NULL AND ${source} IS NOT NULL
        ORDER BY id LIMIT ${BACKFILL_BATCH_ROWS} FOR UPDATE SKIP LOCKED
      )`);
    if (result.changes > BACKFILL_BATCH_ROWS)
      throw new Error('Online copy exceeded its batch limit');
    return result.changes;
  });
}

export async function advanceOnlineCopies(
  client: SqlClient,
  dbScope: PostgresDbScope,
  schema: Schema
) {
  const copies = schema.snapshot().onlineCopies;
  if (!copies) return 0;
  const catalog = await readPostgresCatalogForTables(
    { query: (q) => client.query(q), dbScope },
    Object.keys(copies)
  );
  let changed = 0;
  for (const [table, columns] of Object.entries(copies)) {
    for (const [target, source] of Object.entries(columns)) {
      const copy = { table, target, source };
      assertCopy(schema, catalog, copy);
      changed += await copyNextBatch(client, copy);
    }
  }
  return changed;
}
