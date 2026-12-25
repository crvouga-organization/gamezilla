import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type { SessionReader } from './live-session-reads';

export function readerOf(ctx: QueryCtx): SessionReader {
  function query<T extends Record<string, unknown>>(
    statement: Sql<T>
  ): Promise<T[]>;
  function query(statement: Sql<QueryRow>): Promise<QueryRow[]> {
    return ctx.db.query(statement);
  }
  return { query };
}
