import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import { createCounter } from './process-state';

export type HarnessSql = {
  readonly sqlClient: SqlClient;
  readonly databaseName: string;
  readonly pool?: Pool;
  disconnect(): Promise<void>;
  reset(): Promise<void>;
  exportBytes(): Promise<Uint8Array>;
  importBytes(bytes: Uint8Array): Promise<void>;
};

const harnessSqlSeq = createCounter();

export function nextHarnessSqlDatabaseName(logicalName: string): string {
  const safe = logicalName.replace(/[^a-zA-Z0-9_]/g, '_');
  return `${safe}_${harnessSqlSeq.next()}`;
}

export function sharedSqlClient(sqlClient: SqlClient): SqlClient {
  return propagateRequestMeta(sqlClient, {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: (query) => sqlClient.query(query),
    run: (query) => sqlClient.run(query),
    prepare: (query) => sqlClient.prepare(query),
    transaction: (fn, mode) => sqlClient.transaction(fn, mode),
  });
}

export function handleBoundSqlClient(handle: HarnessSql): SqlClient {
  return sharedSqlClient({
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: (query) => handle.sqlClient.query(query),
    run: (query) => handle.sqlClient.run(query),
    prepare: (query) => handle.sqlClient.prepare(query),
    transaction: (fn, mode) => handle.sqlClient.transaction(fn, mode),
  });
}
