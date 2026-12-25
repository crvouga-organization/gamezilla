// @io-wall-ok build dynamic
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { dumpData, loadData } from '@platform/sql-client-shared/port';
import {
  executeSqlStatements,
  type SqlStatement,
} from '@platform/sql-client-shared/statements';
import type { SqlDataDump } from '@platform/sql-client-shared/types';
import type { Value } from '@platform/sql-shared/sql';
import { Sql } from '@platform/sql-shared/sql';

export const TEST_LOCAL_SQL_GLOBAL = '__testLocalSql';

export type TestLocalSql = {
  query(strings: readonly string[], values: readonly Value[]): Promise<string>;
  run(strings: readonly string[], values: readonly Value[]): Promise<string>;
  dump(): Promise<string>;
  restore(dump: SqlDataDump): Promise<void>;
  executeStatements(statements: readonly SqlStatement[]): Promise<string>;
};

export function exposeLocalSqlForTests(
  client: SqlClient
): (() => void) | undefined {
  if (import.meta.env.VITE_TEST_HOOKS !== '1') return;
  const hook = createTestLocalSql(client);
  Reflect.set(globalThis, TEST_LOCAL_SQL_GLOBAL, hook);
  return () => {
    if (Reflect.get(globalThis, TEST_LOCAL_SQL_GLOBAL) === hook)
      Reflect.deleteProperty(globalThis, TEST_LOCAL_SQL_GLOBAL);
  };
}

export function createTestLocalSql(client: SqlClient): TestLocalSql {
  return {
    executeStatements: async (statements) => {
      const results = await executeSqlStatements(client, statements);
      return JSON.stringify(results);
    },
    query: async (strings, values) => {
      const rows = await client.query(
        new Sql<Record<string, unknown>>(strings, values)
      );
      return JSON.stringify(rows);
    },
    run: async (strings, values) => {
      const result = await client.run(new Sql(strings, values));
      return JSON.stringify(result);
    },
    dump: async () => {
      const data = await client.transaction((tx) => dumpData(tx));
      return JSON.stringify(data);
    },
    restore: (dump) => client.transaction((tx) => loadData(tx, dump)),
  };
}
