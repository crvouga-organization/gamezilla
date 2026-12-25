import type { Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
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
