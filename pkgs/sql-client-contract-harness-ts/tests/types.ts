import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

export type SqlDialect = 'sqlite' | 'postgres';

export type BackendKind =
  | 'emulates-sqlite'
  | 'bun-sqlite'
  | 'sqlite-wasm'
  | 'emulates-postgres'
  | 'pg-pool'
  | 'pg-client'
  | 'bun-postgres';

export type MatrixBackend = {
  readonly kind: BackendKind;
  readonly name: string;
  readonly dialect: SqlDialect;
  readonly client: SqlClient;
  cleanup(tables: readonly string[]): Promise<void>;
  close(): Promise<void>;
};

export type BackendFactory = {
  readonly kind: BackendKind;
  readonly name: string;
  readonly dialect: SqlDialect;
  readonly always: boolean;
  open(): Promise<MatrixBackend>;
};
