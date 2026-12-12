import type ts from 'typescript';

export type SqlIssue = {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
  readonly detail: string;
};

export type SqlStatement = {
  readonly path: string;
  readonly line: number;
  readonly sql: string;
  readonly engine: boolean;
};

export type DiscoverInput = {
  readonly sources: readonly { readonly path: string; readonly text: string }[];
  readonly read: (path: string) => string | null;
  readonly engine: (path: string) => boolean;
};

export type Kind =
  | 'sql'
  | 'ident'
  | 'idents'
  | 'raw'
  | 'unsafe'
  | 'join'
  | 'bulk'
  | 'empty';

export type Binding =
  | { readonly kind: Kind }
  | { readonly kind: 'list'; readonly values: readonly string[] }
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'value' }
  | { readonly kind: 'table'; readonly name: string }
  | { readonly kind: 'tables'; readonly names: readonly string[] }
  | { readonly kind: 'fragment'; readonly sql: string }
  | { readonly kind: 'bad'; readonly rule: string; readonly detail: string };

export type Resolved =
  | { readonly kind: 'value' }
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'literals'; readonly values: readonly string[] }
  | { readonly kind: 'table'; readonly name: string }
  | { readonly kind: 'tables'; readonly names: readonly string[] }
  | { readonly kind: 'sqls'; readonly sqls: readonly string[] }
  | { readonly kind: 'bad'; readonly rule: string; readonly detail: string };

export type FileFacts = {
  readonly path: string;
  readonly source: ts.SourceFile;
  readonly exports: ReadonlyMap<string, Binding>;
};

export type InlinableFn =
  | ts.FunctionDeclaration
  | ts.ArrowFunction
  | ts.FunctionExpression;

export type EvalScope = {
  readonly env: ReadonlyMap<string, Binding>;
  readonly loops: ReadonlyMap<string, readonly string[]>;
  readonly engine: boolean;
};

export const SQL_SPEC = '@pkgs/sql-root-shared-ts/sql';
export const SQL_FILE = 'pkgs/sql-root-shared-ts/src/sql.ts';

export const SQL_REHYDRATE = new Set([
  SQL_FILE,
  'libs/app-root-shared-ts/src/wrap-sql-client.ts',
  'libs/app-root-shared-ts/src/test-local-sql.ts',
  'pkgs/sync-engine-client-ts/src/local-scope-hash.ts',
  'pkgs/sync-engine-shared-ts/src/managed-columns.ts',
  'pkgs/sql-client-sqlite-web-shared-ts/src/sql-wire.ts',
  'pkgs/sql-client-sqlite-web-client-ts/src/sql-host-entry.ts',
  'pkgs/sql-root-harness-ts/tests/sql.test.ts',
]);

export const DRIVERS = new Set([
  'bun:sqlite',
  'better-sqlite3',
  'pg',
  'postgres',
]);
export const EXEC_METHODS = new Set([
  'query',
  'run',
  'exec',
  'prepare',
  'all',
  'get',
]);
export const IDENT_TEXT = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;
export const STATEMENT = /^(?:select|insert|update|delete|with)\b/i;
export const LIST_FAN_LIMIT = 16;
export const STEP_LIMIT = 100_000;
export const STEP_LIMIT_DETAIL =
  'This statement exceeded the analyzer walk limit. Fix: simplify the statement so the checker can finish.';

export const SQL_KINDS = new Set<string>([
  'sql',
  'ident',
  'idents',
  'raw',
  'unsafe',
  'join',
  'bulk',
  'empty',
]);

export const SQL_BUILDERS = new Set([
  'sql',
  'join',
  'bulk',
  'raw',
  'unsafe',
  'ident',
  'idents',
]);

export const EMPTY_LOOPS: ReadonlyMap<string, readonly string[]> = new Map();
