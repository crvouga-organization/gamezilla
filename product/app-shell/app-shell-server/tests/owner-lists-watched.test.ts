import { expect, test } from 'bun:test';
import type { Sql } from '@platform/sql-shared/sql';
import { ownerQueryOf } from '@platform/sync-engine-server/unchanged-answers';
import { bookmarkSamples } from '@platform/sync-engine-shared/bookmark';
import { selectSourceTables } from '@platform/sync-engine-shared/classify';
import {
  resolveQueryStubParams,
  STUB_QUERY_ENV,
} from '@platform/sync-engine-shared/define-query';
import {
  isResultQuery,
  type QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';

const FOUND = new Proxy<Record<string, unknown>>(
  {},
  { get: (_row, column) => `some-${String(column)}` }
);

const ownerLists = Object.values(APP_QUERIES).filter(
  (query): query is QueryDef<unknown> =>
    !isResultQuery(query) && query.changesWith === 'owner'
);

async function tablesReadWhenSomethingIsFound(
  query: QueryDef<unknown>
): Promise<ReadonlySet<string>> {
  const tables = new Set<string>();
  const db = {
    query: async (statement: Sql<unknown>) => {
      for (const table of selectSourceTables(statement) ?? [])
        tables.add(table);
      return [FOUND];
    },
  };
  const params = await resolveQueryStubParams(query);
  for (const held of bookmarkSamples(query))
    await query.run({ db, env: STUB_QUERY_ENV, ...held }, params);
  return tables;
}

test('a list that counts as unchanged watches every table it reads, also those it reads only after finding something', async () => {
  expect(ownerLists.length).toBeGreaterThan(20);
  const unwatched: Record<string, readonly string[]> = {};
  for (const query of ownerLists) {
    const { tables } = await ownerQueryOf(query);
    const read = await tablesReadWhenSomethingIsFound(query);
    const missed = [...read.difference(new Set(tables))];
    if (missed.length > 0) unwatched[query.name] = missed;
  }
  expect(unwatched).toEqual({});
});
