export const SQL_DATA_DUMP_VERSION = 1 as const;

export type SqlDumpValue =
  | null
  | boolean
  | number
  | string
  | readonly SqlDumpValue[]
  | { readonly [key: string]: SqlDumpValue };

export type SqlTableDump = {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly SqlDumpValue[])[];
};

export type SqlDataDump = {
  readonly version: typeof SQL_DATA_DUMP_VERSION;
  readonly tables: Readonly<Record<string, SqlTableDump>>;
};

export type SqlDataDumpOptions = {
  readonly tables?: readonly string[];
};

export function validatedTableNames(dump: SqlDataDump): string[] {
  const names = Object.keys(dump.tables).sort();
  for (const name of names) {
    const table = dump.tables[name];
    if (
      !table ||
      table.columns.length === 0 ||
      new Set(table.columns).size !== table.columns.length
    )
      throw new Error('Invalid checkpoint columns for ' + name);
    if (table.rows.some((row) => row.length !== table.columns.length))
      throw new Error('Invalid checkpoint row width for ' + name);
  }
  return names;
}
