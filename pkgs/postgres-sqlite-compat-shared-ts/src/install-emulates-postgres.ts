import type { Database } from 'emulates/postgres';
import { sqliteJsonInstallStatementsForEmulatesPostgres } from './json-functions-sql';

export type InstallEmulatesPostgresSqliteCompatOptions = {
  readonly db: Database;
};

export function installEmulatesPostgresSqliteCompat(
  opts: InstallEmulatesPostgresSqliteCompatOptions
): void {
  for (const statement of sqliteJsonInstallStatementsForEmulatesPostgres()) {
    opts.db.exec(statement);
  }
}
