import type { Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

type QueryDb = QueryCtx['db'];

const MISSING_RELATION = /no such table|relation "[^"]+" does not exist/;

export function isMissingRelation(err: unknown): boolean {
  return MISSING_RELATION.test(String(err));
}

export async function rowsOrEmpty(
  db: QueryDb,
  statement: Sql<unknown>
): Promise<readonly QueryRow[]> {
  try {
    return await db.query(statement);
  } catch (err) {
    if (isMissingRelation(err)) return [];
    throw err;
  }
}
