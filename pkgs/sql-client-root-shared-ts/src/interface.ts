import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import type { PostgresDbScope } from './postgres-db-scope';

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface PreparedStatement<
  T extends Record<string, unknown> = Record<string, unknown>,
> {
  query(params?: Value[]): Promise<T[]>;
  run(params?: Value[]): Promise<RunResult>;
}

export type SqlTransactionMode = 'read-only-snapshot' | 'read-committed';

export interface SqlClient {
  connect(): Promise<void>;

  disconnect(): Promise<void>;

  query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]>;

  run(query: Sql<unknown>): Promise<RunResult>;

  runBatch?(statements: readonly Sql<unknown>[]): Promise<void>;

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T>;

  prepare<T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T>;
}

export type SqlTx = Pick<SqlClient, 'query' | 'run' | 'runBatch'>;

export interface PostgresSqlClient extends SqlClient {
  readonly dbScope: PostgresDbScope;
}

const PIPELINED_COMMIT_SYMBOL = Symbol.for(
  '@pkgs/sql-client-root-shared-ts/pipelined-commit'
);

class PipelinedCommitBox {
  constructor(readonly commit: () => void) {}
}

export function attachPipelinedCommit<T extends object>(
  target: T,
  commit: () => void
): T {
  Reflect.set(target, PIPELINED_COMMIT_SYMBOL, new PipelinedCommitBox(commit));
  return target;
}

export function schedulePipelinedCommit(tx: object): boolean {
  const box: unknown = Reflect.get(tx, PIPELINED_COMMIT_SYMBOL);
  if (!(box instanceof PipelinedCommitBox)) return false;
  box.commit();
  return true;
}

export function copyPipelinedCommit(source: object, target: object): void {
  const box: unknown = Reflect.get(source, PIPELINED_COMMIT_SYMBOL);
  if (
    box instanceof PipelinedCommitBox &&
    !(
      Reflect.get(target, PIPELINED_COMMIT_SYMBOL) instanceof PipelinedCommitBox
    )
  ) {
    Reflect.set(target, PIPELINED_COMMIT_SYMBOL, box);
  }
}

const COALESCED_JSON_READS_SYMBOL = Symbol.for(
  '@pkgs/sql-client-root-shared-ts/coalesced-json-reads'
);

export function markSupportsCoalescedJsonReads<T extends object>(target: T): T {
  Reflect.set(target, COALESCED_JSON_READS_SYMBOL, true);
  return target;
}

export function supportsCoalescedJsonReads(source: object): boolean {
  return Reflect.get(source, COALESCED_JSON_READS_SYMBOL) === true;
}

export function assertQuery<T extends Record<string, unknown>>(
  query: Sql<T>,
  sqlClient: SqlClient
): asserts query is Sql<T> {
  assert.notThrows(() => sqlClient.prepare(query), 'Invalid SQL query', {
    sql: query.sql,
  });
}
