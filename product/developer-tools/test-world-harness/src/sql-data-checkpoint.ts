import type { SqlClient } from '@platform/sql-client-shared/interface';
import { dumpData, loadData } from '@platform/sql-client-shared/port';
import {
  SQL_DATA_DUMP_VERSION,
  type SqlDataDump,
  type SqlTableDump,
} from '@platform/sql-client-shared/types';
import { isJsonRecord } from './json-shapes';

export function sqlDataCheckpoint(client: SqlClient) {
  return {
    exportBytes: async () => {
      const data = await client.transaction((tx) => dumpData(tx));
      return new TextEncoder().encode(JSON.stringify(data));
    },
    importBytes: async (bytes: Uint8Array) => {
      const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
      const dump = parseSqlDataDump(raw);
      await client.transaction((tx) => loadData(tx, dump));
    },
  };
}

function isTableDump(value: unknown): value is SqlTableDump {
  return (
    isJsonRecord(value) &&
    Array.isArray(value['columns']) &&
    value['columns'].every((column) => typeof column === 'string') &&
    Array.isArray(value['rows']) &&
    value['rows'].every((row) => Array.isArray(row))
  );
}

export function parseSqlDataDump(raw: unknown): SqlDataDump {
  if (
    !isJsonRecord(raw) ||
    raw['version'] !== SQL_DATA_DUMP_VERSION ||
    !isJsonRecord(raw['tables'])
  )
    throw new Error('checkpoint bytes are not a SqlDataDump');
  const tables: Record<string, SqlTableDump> = {};
  for (const [name, table] of Object.entries(raw['tables'])) {
    if (!isTableDump(table))
      throw new Error(`checkpoint table ${name} is not a SqlTableDump`);
    tables[name] = table;
  }
  return { version: SQL_DATA_DUMP_VERSION, tables };
}
