import { present } from '@pkgs/assert-root-shared-ts/present';
import sql, { bulk, ident, join, raw } from '@pkgs/sql-root-shared-ts/sql';
import {
  mapSqlPerTable,
  runSqlChunks,
} from '@pkgs/sql-root-shared-ts/sql-batches';
import { rowToDumpValues, toBindValue } from './cell-codec';
import type { SqlClient } from './interface';
import { runSqlStatements, runWithSqlSavepoint } from './statements';
import type { SqlDataDump, SqlDataDumpOptions, SqlTableDump } from './types';
import { SQL_DATA_DUMP_VERSION, validatedTableNames } from './types';

export async function listSqliteUserTables(
  client: SqlClient
): Promise<readonly string[]> {
  const rows = await client.query<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name COLLATE NOCASE ASC`
  );
  return rows.map((r) => r.name);
}

async function dumpSqliteTable(
  client: SqlClient,
  table: string
): Promise<SqlTableDump> {
  const rows = await client.query<Record<string, unknown>>(
    raw(`SELECT * FROM ${quoteIdent(table)}`)
  );
  if (rows.length === 0) {
    const info = await client.query<{ name: string }>(
      raw(`PRAGMA table_info(${quoteIdent(table)})`)
    );
    const columns = info.map((c) => c.name).sort();
    return { columns, rows: [] };
  }
  const columns = Object.keys(present(rows[0], 'rows[0]')).sort();
  return {
    columns,
    rows: rows.map((row) => rowToDumpValues(columns, row)),
  };
}

export async function dumpSqliteData(
  client: SqlClient,
  opts?: SqlDataDumpOptions
): Promise<SqlDataDump> {
  const allTables = await listSqliteUserTables(client);
  const tables =
    opts?.tables !== undefined
      ? opts.tables.filter((t) => allTables.includes(t))
      : allTables;
  const out: Record<string, SqlTableDump> = {};
  for (const table of tables) {
    out[table] = await dumpSqliteTable(client, table);
  }
  return { version: SQL_DATA_DUMP_VERSION, tables: out };
}

export async function loadSqliteData(
  client: SqlClient,
  dump: SqlDataDump
): Promise<void> {
  const version: number = dump.version;
  if (version !== SQL_DATA_DUMP_VERSION) {
    throw new Error(
      `loadSqliteData: unsupported dump version ${String(version)}`
    );
  }
  const names = validatedTableNames(dump);
  if (!names.length) return;
  const txState = { entered: false };
  try {
    await client.transaction((tx) => {
      txState.entered = true;
      return restoreTables(tx, names, dump);
    });
  } catch (error) {
    if (
      txState.entered ||
      !(error instanceof Error) ||
      !error.message.includes('cannot start a transaction within a transaction')
    )
      throw error;
    await restoreTables(client, names, dump);
  }
}

async function assertNoExternalActions(
  tx: SqlClient,
  names: readonly string[]
) {
  const included = new Set(names.map((name) => name.toLowerCase()));
  await mapSqlPerTable(await listSqliteUserTables(tx), async (table) => {
    if (included.has(table.toLowerCase())) return;
    const edges = await tx.query<{ table: string; on_delete: string }>(
      raw(`PRAGMA foreign_key_list(${quoteIdent(table)})`)
    );
    if (
      edges.some(
        (edge) =>
          included.has(edge.table.toLowerCase()) &&
          ['CASCADE', 'SET NULL', 'SET DEFAULT'].includes(
            edge.on_delete.toUpperCase()
          )
      )
    )
      throw new Error('SQLite checkpoint would modify omitted table ' + table);
  });
}

async function restoreTables(
  tx: SqlClient,
  names: readonly string[],
  dump: SqlDataDump
) {
  await assertNoExternalActions(tx, names);
  const [state] = await tx.query<{ defer_foreign_keys: number }>(
    raw('PRAGMA defer_foreign_keys')
  );
  if (state?.defer_foreign_keys === 0)
    await tx.run(raw('PRAGMA defer_foreign_keys = ON'));
  try {
    await runWithSqlSavepoint({
      tx,
      name: 'checkpoint_import',
      run: async () => {
        await runSqlStatements(
          tx,
          names.map((table) => sql`DELETE FROM ${ident(table)}`)
        );
        for (const table of names)
          await insertTableDump(
            tx,
            table,
            present(dump.tables[table], 'table dump')
          );
        const violations = await tx.query<Record<string, unknown>>(
          raw('PRAGMA foreign_key_check')
        );
        if (violations.length)
          throw new Error('SQLite checkpoint violates a foreign key');
      },
      onRollback: (error) =>
        new Promise<never>(() => {
          throw error;
        }),
    });
  } finally {
    if (state?.defer_foreign_keys === 0)
      await tx.run(raw('PRAGMA defer_foreign_keys = OFF'));
  }
}

async function insertTableDump(
  client: SqlClient,
  table: string,
  slice: SqlTableDump
): Promise<void> {
  const { columns, rows } = slice;
  if (rows.length === 0) {
    const info = await client.query<{ name: string }>(
      raw(`PRAGMA table_info(${quoteIdent(table)})`)
    );
    const names = new Set(info.map((column) => column.name));
    if (columns.some((column) => !names.has(column)))
      throw new Error('Unknown checkpoint column for ' + table);
    return;
  }
  const colIdents = join(columns.map((c) => ident(c)));
  const chunkSize = Math.max(10, Math.floor(10_000 / columns.length));
  await runSqlChunks(rows, chunkSize, async (chunk) => {
    const values = chunk.map((row) =>
      columns.map((_, i) => toBindValue(row[i]))
    );
    await client.run(
      sql`INSERT INTO ${ident(table)} (${colIdents}) VALUES ${bulk(values)}`
    );
  });
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
