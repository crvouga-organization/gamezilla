import { SQL_FILE } from './sql-resolve-types';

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
