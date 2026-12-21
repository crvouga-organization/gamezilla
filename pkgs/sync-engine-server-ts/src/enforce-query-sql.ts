import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  classify,
  selectSourceTables,
} from '@pkgs/sync-engine-shared-ts/classify';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import { analyzeFastEntitySql, analyzeFastResultSql } from './fast-query-sql';

const ENFORCE_CACHE_MAX = 256;

type EntityVerdict =
  | { readonly kind: 'passthrough' }
  | { readonly kind: 'deleted_at_predicate' }
  | { readonly kind: 'inline_limit' }
  | { readonly kind: 'ok'; readonly wrapDeletedAt: boolean };

type ResultVerdict =
  | { readonly kind: 'non_read'; readonly statementKind: string }
  | { readonly kind: 'read'; readonly sources: readonly string[] | null };

const entityVerdictCache = new Map<string, EntityVerdict>();
const resultVerdictCache = new Map<string, ResultVerdict>();

function touchVerdictCache<T>(cache: Map<string, T>, key: string, value: T): T {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= ENFORCE_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
}

function classifyEntityVerdict(query: Sql<unknown>): EntityVerdict {
  const cached = entityVerdictCache.get(query.text);
  if (cached !== undefined) {
    return touchVerdictCache(entityVerdictCache, query.text, cached);
  }
  const fast = analyzeFastEntitySql(query.text);
  if (fast !== null) {
    const verdict: EntityVerdict = fast.hasDeletedAtPredicate
      ? { kind: 'deleted_at_predicate' }
      : fast.hasLimit
        ? { kind: 'inline_limit' }
        : { kind: 'ok', wrapDeletedAt: false };
    return touchVerdictCache(entityVerdictCache, query.text, verdict);
  }
  const classified = classify(query);
  const verdict: EntityVerdict =
    classified.kind !== 'read'
      ? { kind: 'passthrough' }
      : classified.hasDeletedAtPredicate
        ? { kind: 'deleted_at_predicate' }
        : classified.hasLimit
          ? { kind: 'inline_limit' }
          : {
              kind: 'ok',
              wrapDeletedAt:
                !classified.hasDeletedAtColumn && !classified.selectsStar,
            };
  return touchVerdictCache(entityVerdictCache, query.text, verdict);
}

function classifyResultVerdict(query: Sql<unknown>): ResultVerdict {
  const cached = resultVerdictCache.get(query.text);
  if (cached !== undefined) {
    return touchVerdictCache(resultVerdictCache, query.text, cached);
  }
  const fast = analyzeFastResultSql(query.text);
  if (fast !== null) {
    return touchVerdictCache(resultVerdictCache, query.text, {
      kind: 'read',
      sources: fast.sources,
    });
  }
  const classified = classify(query);
  if (classified.kind !== 'read') {
    return touchVerdictCache(resultVerdictCache, query.text, {
      kind: 'non_read',
      statementKind: classified.kind,
    });
  }
  return touchVerdictCache(resultVerdictCache, query.text, {
    kind: 'read',
    sources: selectSourceTables(query),
  });
}

export function toRowQuery(query: Sql<unknown>): Sql<QueryRow> {
  return sql<QueryRow>`${query}`;
}

export function enforceEntitySql(
  query: Sql<unknown>,
  limit: number
): Sql<QueryRow> {
  const verdict = classifyEntityVerdict(query);
  if (verdict.kind === 'passthrough') {
    return toRowQuery(query);
  }
  if (verdict.kind === 'deleted_at_predicate') {
    assert.fail(
      'defineQuery.run must not filter on deleted_at (tombstones must sync)'
    );
  }
  if (verdict.kind === 'inline_limit') {
    assert.fail(
      'defineQuery.run must not include inline LIMIT; use the query limit field'
    );
  }
  const next = verdict.wrapDeletedAt
    ? sql<QueryRow>`SELECT *, deleted_at FROM (${query}) AS _sync_q`
    : toRowQuery(query);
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
  const verdict = classifyResultVerdict(query);
  assert.ok(
    verdict.kind === 'read',
    `Result query ${queryName} may only read: authoritative results are never written by a query`,
    { kind: verdict.kind === 'non_read' ? verdict.statementKind : 'read' }
  );
  const inferred = verdict.sources;
  assert.ok(
    inferred !== null || declaredSources.length > 0,
    `Result query ${queryName}: cannot infer source tables from this statement; declare sources on the query`
  );
  return {
    query: toRowQuery(query),
    sources: [...(inferred ?? [])],
  };
}
