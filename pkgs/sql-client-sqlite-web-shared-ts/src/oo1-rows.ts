import { present } from '@pkgs/assert-root-shared-ts/present';
import type sqlite3InitModule from '@sqlite.org/sqlite-wasm';

type Sqlite3Static = Awaited<ReturnType<typeof sqlite3InitModule>>;
type Statement = ReturnType<
  InstanceType<Sqlite3Static['oo1']['DB']>['prepare']
>;

type ColumnReads = {
  readonly sqlite3_column_type: (statement: number, column: number) => number;
  readonly sqlite3_column_double: (statement: number, column: number) => number;
  readonly sqlite3_column_text: (statement: number, column: number) => number;
  readonly sqlite3_column_bytes: (statement: number, column: number) => number;
};

const MAX_QUERY_ROWS = 10_000_000;
const UTF8 = new TextDecoder();

export type RowReader = (stmt: Statement) => Record<string, unknown>[];

export function createRowReader(sqlite3: Sqlite3Static): RowReader {
  const { capi, wasm } = sqlite3;
  const reads: ColumnReads = wasm.exports;

  function text(statement: number, column: number): string {
    const start = reads.sqlite3_column_text(statement, column);
    const length = reads.sqlite3_column_bytes(statement, column);
    return UTF8.decode(wasm.heap8u().subarray(start, start + length));
  }

  function integer(stmt: Statement, statement: number, column: number) {
    const value = reads.sqlite3_column_double(statement, column);
    return Number.isSafeInteger(value) ? value : stmt.get(column);
  }

  function columnValue(stmt: Statement, statement: number, column: number) {
    switch (reads.sqlite3_column_type(statement, column)) {
      case capi.SQLITE_NULL:
        return null;
      case capi.SQLITE_TEXT:
        return text(statement, column);
      case capi.SQLITE_INTEGER:
        return integer(stmt, statement, column);
      case capi.SQLITE_FLOAT:
        return reads.sqlite3_column_double(statement, column);
      default:
        return stmt.get(column);
    }
  }

  function row(stmt: Statement, statement: number, names: readonly string[]) {
    const values: Record<string, unknown> = {};
    for (let column = 0; column < names.length; column++)
      values[present(names[column], 'names[column]')] = columnValue(
        stmt,
        statement,
        column
      );
    return values;
  }

  return (stmt) => {
    const rows: Record<string, unknown>[] = [];
    if (!stmt.step()) return rows;
    const statement = present(stmt.pointer, 'an open statement pointer');
    const names = stmt.getColumnNames();
    for (let index = 0; index < MAX_QUERY_ROWS; index++) {
      rows.push(row(stmt, statement, names));
      if (!stmt.step()) return rows;
    }
    throw new Error(`SQLite query returned more than ${MAX_QUERY_ROWS} rows`);
  };
}
