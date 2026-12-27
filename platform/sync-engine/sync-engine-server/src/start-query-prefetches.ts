import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import type {
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { parseParamsSync } from '@platform/sync-engine-shared/standard-schema';
import { toRowQuery } from './enforce-query-sql';
import type { QueryBatchItem } from './parse-batch-body';

function tryParsePrefetchParams(
  def: QueryContract | undefined,
  rawParams: unknown
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  if (def === undefined || isResultQuery(def) || def.prefetch === undefined) {
    return { ok: false };
  }
  try {
    return { ok: true, value: parseParamsSync(def, rawParams) };
  } catch {
    return { ok: false };
  }
}

function collectPrefetchGroups(
  queries: QueryRegistry,
  items: readonly QueryBatchItem[]
): Map<string, unknown[]> {
  const byName = new Map<string, unknown[]>();
  for (const item of items) {
    const parsed = tryParsePrefetchParams(queries[item.name], item.params);
    if (!parsed.ok) continue;
    const bucket = byName.get(item.name);
    if (bucket === undefined) byName.set(item.name, [parsed.value]);
    else bucket.push(parsed.value);
  }
  return byName;
}

function runOnePrefetch(
  def: QueryContract | undefined,
  authDb: SqlClient,
  paramsList: readonly unknown[]
): Promise<unknown> | undefined {
  if (def === undefined || isResultQuery(def) || def.prefetch === undefined) {
    return undefined;
  }
  const db = propagateRequestMeta(authDb, {
    query: (query: Sql<unknown>) => authDb.query(toRowQuery(query)),
  });
  try {
    const work = def.prefetch(db, paramsList);
    return work === undefined
      ? undefined
      : Promise.resolve(work).catch(() => undefined);
  } catch {
    return undefined;
  }
}

export function startQueryPrefetches(
  queries: QueryRegistry,
  db: SqlClient,
  items: readonly QueryBatchItem[]
): readonly Promise<unknown>[] {
  return [...collectPrefetchGroups(queries, items)].flatMap(
    ([name, paramsList]) => runOnePrefetch(queries[name], db, paramsList) ?? []
  );
}
