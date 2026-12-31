import type { Sql } from '@platform/sql-shared/sql';
import { bookmarkSamples } from '@platform/sync-engine-shared/bookmark';
import {
  resolveQueryStubParams,
  STUB_QUERY_ENV,
} from '@platform/sync-engine-shared/define-query';
import type {
  QueryContract,
  QueryCtx,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { queryTableNames } from '@platform/sync-engine-snapshots-client/sql-watch';

const NOTHING_STORED: QueryCtx['db'] = { query: () => Promise.resolve([]) };

export function tablesNoted(
  tables: Set<string>,
  { query }: QueryCtx['db']
): QueryCtx['db'] {
  return {
    query: (statement: Sql<unknown>) => {
      for (const table of queryTableNames(statement.sql)) tables.add(table);
      return query(statement);
    },
  };
}

export async function tablesReadBy(
  query: QueryContract
): Promise<readonly string[]> {
  if (isResultQuery(query)) return query.sources;
  const params = await resolveQueryStubParams(query);
  const tables = new Set<string>();
  for (const held of bookmarkSamples(query))
    await query.run(
      {
        db: tablesNoted(tables, NOTHING_STORED),
        env: STUB_QUERY_ENV,
        ...held,
      },
      params
    );
  return [...tables.union(new Set(query.hydrates))].sort();
}
