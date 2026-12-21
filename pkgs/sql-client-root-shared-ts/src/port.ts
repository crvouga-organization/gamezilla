import { getUnderlyingSqlClient } from './impl-agnostic';
import type { PostgresSqlClient, SqlClient } from './interface';
import {
  dumpPostgresData,
  listPostgresUserTables,
  loadPostgresData,
} from './postgres';
import { dumpSqliteData, listSqliteUserTables, loadSqliteData } from './sqlite';
import type { SqlDataDump, SqlDataDumpOptions } from './types';

export type SqlDataSnapshotPort = {
  listUserTables(): Promise<readonly string[]>;
  dumpData(opts?: SqlDataDumpOptions): Promise<SqlDataDump>;
  loadData(dump: SqlDataDump): Promise<void>;
};

function isPostgresSqlClient(client: SqlClient): client is PostgresSqlClient {
  return 'dbScope' in client;
}

export function bindSqlDataSnapshot(client: SqlClient): SqlDataSnapshotPort {
  const inner = getUnderlyingSqlClient(client);
  if (isPostgresSqlClient(inner)) {
    return {
      listUserTables: () => listPostgresUserTables(inner),
      dumpData: (opts) => dumpPostgresData(inner, opts),
      loadData: (dump) => loadPostgresData(inner, dump),
    };
  }
  return {
    listUserTables: () => listSqliteUserTables(inner),
    dumpData: (opts) => dumpSqliteData(inner, opts),
    loadData: (dump) => loadSqliteData(inner, dump),
  };
}

export function listUserTables(client: SqlClient): Promise<readonly string[]> {
  return new Promise<readonly string[]>((resolve) => {
    resolve(bindSqlDataSnapshot(client).listUserTables());
  });
}

export function dumpData(
  client: SqlClient,
  opts?: SqlDataDumpOptions
): Promise<SqlDataDump> {
  return new Promise<SqlDataDump>((resolve) => {
    resolve(bindSqlDataSnapshot(client).dumpData(opts));
  });
}

export function loadData(client: SqlClient, dump: SqlDataDump): Promise<void> {
  return new Promise<void>((resolve) => {
    resolve(bindSqlDataSnapshot(client).loadData(dump));
  });
}
