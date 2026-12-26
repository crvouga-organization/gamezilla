import { assert } from '@platform/assert-shared/singleton';
import type { Sql, Value } from '@platform/sql-shared/sql';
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

export type SqlTransactionMode =
  | 'read-only-snapshot'
  | 'read-committed'
  | 'serializable-pipelined-begin'
  | 'foreground-local-write';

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
  '@platform/sql-client-shared/pipelined-commit'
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

export function hasPipelinedCommit(tx: object): boolean {
  return Reflect.get(tx, PIPELINED_COMMIT_SYMBOL) instanceof PipelinedCommitBox;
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

export type SnapshotCompanionResult<
  T extends Record<string, unknown>,
  C extends Record<string, unknown>,
> = {
  readonly rows: T[];
  readonly companion: C[] | null;
};

export type SnapshotCompanionReader = <
  T extends Record<string, unknown>,
  C extends Record<string, unknown>,
>(
  query: Sql<T>,
  companion: Sql<C>
) => Promise<SnapshotCompanionResult<T, C>>;

const snapshotCompanions = new WeakMap<object, SnapshotCompanionReader>();

export function attachSnapshotCompanion<T extends object>(
  target: T,
  read: SnapshotCompanionReader
): T {
  snapshotCompanions.set(target, read);
  return target;
}

export function getSnapshotCompanion(
  source: object
): SnapshotCompanionReader | undefined {
  return snapshotCompanions.get(source);
}

export function copySnapshotCompanion(source: object, target: object): void {
  const reader = snapshotCompanions.get(source);
  if (reader !== undefined && !snapshotCompanions.has(target)) {
    snapshotCompanions.set(target, reader);
  }
}

export function assertQuery<T extends Record<string, unknown>>(
  query: Sql<T>,
  sqlClient: SqlClient
): asserts query is Sql<T> {
  assert.notThrows(() => sqlClient.prepare(query), 'Invalid SQL query', {
    sql: query.sql,
  });
}

type Statement = { readonly sql: string; readonly values: readonly Value[] };
type Row = Record<string, unknown>;

export type WatchProgram = { readonly module: string; readonly name: string };

export type QueryProjection =
  | {
      readonly kind: 'hash';
      readonly tables: readonly (readonly [string, Statement])[];
      readonly limit: number;
    }
  | {
      readonly kind: 'watch';
      readonly program?: WatchProgram | undefined;
      readonly base: string | null;
      readonly version: string;
    }
  | { readonly kind: 'forget'; readonly base: string };

export type ProjectedQuery = Statement & {
  readonly projection: QueryProjection;
};
export type WatchPatch<T extends Row = Row> = {
  readonly base: string;
  readonly length: number;
  readonly changes: readonly (readonly [number, T | number])[];
};

export type ProjectionResult = Row[] | string | WatchPatch | null;
type Projector = {
  readonly version: () => string;
  readonly read: (query: ProjectedQuery) => Promise<unknown>;
};

const projectors = new WeakMap<object, Projector>();

export function attachQueryProjector(db: object, projector: Projector): void {
  projectors.set(db, projector);
}

export function queryProjector(db: object): Projector | undefined {
  return projectors.get(db);
}

export type TransactionProgram = {
  readonly module: string;
  readonly input: unknown;
};
export type ProgramResult = Readonly<Record<string, unknown>>;
export type ProgramRunner = (
  program: TransactionProgram
) => Promise<ProgramResult | null>;
export type ProgramPreparer = (program: TransactionProgram) => Promise<void>;
