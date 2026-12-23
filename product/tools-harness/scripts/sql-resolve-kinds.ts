import { SQL_FILE } from './sql-resolve-types';

export const SQL_REHYDRATE = new Set([
  SQL_FILE,
  'product/app-shared/src/wrap-sql-client.ts',
  'product/app-shared/src/test-local-sql.ts',
  'platform/sync-engine-client/src/local-scope-hash.ts',
  'platform/sync-engine-shared/src/managed-columns.ts',
  'platform/sql-client-sqlite-web-shared/src/sql-wire.ts',
  'platform/sql-client-sqlite-web-client/src/sql-host-entry.ts',
  'platform/sql-harness/tests/sql.test.ts',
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
