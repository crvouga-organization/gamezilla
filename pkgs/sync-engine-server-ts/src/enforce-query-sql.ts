import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  classify,
  selectSourceTables,
} from '@pkgs/sync-engine-shared-ts/classify';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import {
  fastAnalyzeEntityRead,
  fastInferResultSources,
} from './fast-query-sql';

type CachedEntityRead = {
  readonly selectsStar: boolean;
  readonly hasDeletedAtColumn: boolean;
  readonly hasDeletedAtPredicate: boolean;
  readonly hasLimit: boolean;
};

const ENFORCE_CACHE_MAX = 512;
const entityReadCache = new Map<string, CachedEntityRead>();
const resultSourcesCache = new Map<string, readonly string[]>();

function cacheGet<T>(cache: Map<string, T>, key: string): T | undefined {
  const hit = cache.get(key);
  if (hit === undefined) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function cacheSet<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= ENFORCE_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function analyzeEntityRead(query: Sql<unknown>): CachedEntityRead | null {
  const key = query.sql;
  const cached = cacheGet(entityReadCache, key);
  if (cached !== undefined) return cached;
  const fast = fastAnalyzeEntityRead(key);
  if (fast !== null) {
    const resolved: CachedEntityRead = {
      selectsStar: true,
      hasDeletedAtColumn: true,
      hasDeletedAtPredicate: fast.hasDeletedAtPredicate,
      hasLimit: fast.hasLimit,
    };
    cacheSet(entityReadCache, key, resolved);
    return resolved;
  }
  const classified = classify(query);
  if (classified.kind !== 'read') return null;
  const resolved: CachedEntityRead = {
    selectsStar: classified.selectsStar,
    hasDeletedAtColumn: classified.hasDeletedAtColumn,
    hasDeletedAtPredicate: classified.hasDeletedAtPredicate,
    hasLimit: classified.hasLimit,
  };
  cacheSet(entityReadCache, key, resolved);
  return resolved;
}

export function toRowQuery(query: Sql<unknown>): Sql<QueryRow> {
  return sql<QueryRow>`${query}`;
}

export function enforceEntitySql(
  query: Sql<unknown>,
  limit: number
): Sql<QueryRow> {
  const analyzed = analyzeEntityRead(query);
  if (analyzed === null) {
    return toRowQuery(query);
  }
  if (analyzed.hasDeletedAtPredicate) {
    assert.fail(
      'defineQuery.run must not filter on deleted_at (tombstones must sync)'
    );
  }
  let next: Sql<QueryRow> = toRowQuery(query);
  if (!analyzed.hasDeletedAtColumn && !analyzed.selectsStar) {
    next = sql<QueryRow>`SELECT *, deleted_at FROM (${query}) AS _sync_q`;
  }
  if (analyzed.hasLimit) {
    assert.fail(
      'defineQuery.run must not include inline LIMIT; use the query limit field'
    );
  }
  return sql<QueryRow>`${next} LIMIT ${limit + 1}`;
}

export type ResultSql = {
  readonly query: Sql<QueryRow>;
  readonly sources: readonly string[];
};

export function enforceResultSql(
  query: Sql<unknown>,
  queryName: string,
  declaredSources: readonly string[]
): ResultSql {
  const key = query.sql;
  const cached = cacheGet(resultSourcesCache, key);
  if (cached !== undefined) {
    return { query: toRowQuery(query), sources: [...cached] };
  }
  const fastSources = fastInferResultSources(key);
  if (fastSources !== null) {
    if (fastSources.length > 0 || declaredSources.length > 0) {
      cacheSet(resultSourcesCache, key, fastSources);
      return { query: toRowQuery(query), sources: [...fastSources] };
    }
  }
  const classified = classify(query);
  assert.ok(
    classified.kind === 'read',
    `Result query ${queryName} may only read: authoritative results are never written by a query`,
    { kind: classified.kind }
  );
  const inferred = selectSourceTables(query);
  assert.ok(
    inferred !== null || declaredSources.length > 0,
    `Result query ${queryName}: cannot infer source tables from this statement; declare sources on the query`
  );
  const sources = [...(inferred ?? [])];
  if (inferred !== null) {
    cacheSet(resultSourcesCache, key, sources);
  }
  return {
    query: toRowQuery(query),
    sources,
  };
}
