import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  getRequestReadScope,
  propagateRequestMeta,
  requestReadSharing,
  withScopedRequestCache,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { ResultRunnerRegistry } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import { RetryableQueryError } from '@pkgs/sync-engine-shared-ts/define-query';
import type {
  QueryContract,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import { isResultQuery } from '@pkgs/sync-engine-shared-ts/queries-types';
import { parseParamsSync } from '@pkgs/sync-engine-shared-ts/standard-schema';

import type { AuthErrorBody } from '@pkgs/sync-engine-shared-ts/v2';
import { MAX_QUERY_BODY_BYTES } from '@pkgs/sync-engine-shared-ts/v2';
import type { Hono } from 'hono';
import { isAuthErrorBody } from './auth-error';
import { syncBodyCap } from './body-cap';
import { toRowQuery } from './enforce-query-sql';
import type { QueryBatchItem } from './parse-batch-body';
import { parseQueryBatchBody, takeParsedQueryBatch } from './parse-batch-body';
import type { SyncSqlVariables } from './resolve-request-sql';
import { resolveRequestSql } from './resolve-request-sql';
import {
  prefetchSharedTopicSeqs,
  type QueryTruncation,
  type RunQueryInput,
  runGroupedQuery,
  runQuery,
  type SharedQueryCache,
} from './run-query';
import type { ComposedQueryEnv } from './run-result-query';
import type { SyncAppAuth } from './sync-app-auth';
import { assertSyncProtocol } from './sync-protocol-gate';

type RunQueryDeps = {
  readonly db: SqlClient;
  readonly registry: QueryRegistry;
  readonly runners?: ResultRunnerRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly auth: SyncAppAuth & { readonly now: () => Date };
  readonly nextCheckpoint: () => string;
  readonly strictQueryLimits?: boolean;
  readonly onTruncated?: (clip: QueryTruncation) => void;
  readonly sharedQueryCache?: SharedQueryCache;
  readonly batchTopicSeqs?: Map<Topic, string | null>;
  readonly batchTopicSeqPromises?: Map<Topic, Promise<string | null>>;
};

function queryInput(body: QueryBatchItem): RunQueryInput {
  return {
    name: body.name,
    params: body.params,
    ...(body.lastHash !== undefined ? { lastHash: body.lastHash } : {}),
    ...(body.checkpoint !== undefined ? { checkpoint: body.checkpoint } : {}),
    ...(body.version !== undefined ? { version: body.version } : {}),
    ...(body.period !== undefined ? { period: body.period } : {}),
  };
}

async function runOne(deps: RunQueryDeps, body: QueryBatchItem) {
  try {
    return await runQuery(deps, queryInput(body));
  } catch (error) {
    if (
      !(error instanceof RetryableQueryError) ||
      body.supportsRetryableErrors !== true
    )
      throw error;
    return {
      status: 'retry_later' as const,
      code: error.code,
      retryAfterMs: error.retryAfterMs,
    };
  }
}

type IndexedItem = readonly [number, QueryBatchItem];
type BatchResponse = Awaited<ReturnType<typeof runOne>>;

function groupedDef(deps: RunQueryDeps, item: QueryBatchItem) {
  const def = deps.registry[item.name];
  if (def === undefined || isResultQuery(def)) return undefined;
  return def.runMany === undefined ? undefined : def;
}

async function runGroup(
  deps: RunQueryDeps,
  group: readonly IndexedItem[],
  responses: BatchResponse[]
): Promise<void> {
  const [first] = group;
  const def = first === undefined ? undefined : groupedDef(deps, first[1]);
  assert.defined(def, 'query group needs a query that reads together');
  const answers = await runGroupedQuery(
    deps,
    def,
    group.map(([, item]) => queryInput(item))
  );
  for (const [position, [index]] of group.entries()) {
    const answer = answers[position];
    assert.defined(answer, 'query group response missing');
    responses[index] = answer;
  }
}

function isComposed(deps: RunQueryDeps, item: QueryBatchItem): boolean {
  return deps.runners?.[item.name]?.compose !== undefined;
}

function needsSnapshotTransaction(
  deps: RunQueryDeps,
  item: QueryBatchItem
): boolean {
  const def = deps.registry[item.name];
  if (def === undefined || !isResultQuery(def)) return false;
  const runner = deps.runners?.[item.name];
  return runner?.compose === undefined && runner?.singleStatement !== true;
}

async function runBatch(
  deps: RunQueryDeps,
  items: readonly QueryBatchItem[]
): Promise<BatchResponse[]> {
  const responses = new Array<BatchResponse>(items.length);
  const parallel: IndexedItem[] = [];
  const transactional: IndexedItem[] = [];
  const composed: IndexedItem[] = [];
  const groups = new Map<string, IndexedItem[]>();
  for (const [index, item] of items.entries()) {
    if (isComposed(deps, item)) composed.push([index, item]);
    else if (needsSnapshotTransaction(deps, item))
      transactional.push([index, item]);
    else if (groupedDef(deps, item) !== undefined) {
      const group = groups.get(item.name);
      if (group === undefined) groups.set(item.name, [[index, item]]);
      else group.push([index, item]);
    } else parallel.push([index, item]);
  }
  await Promise.all([
    ...[...groups.values()].map((group) => runGroup(deps, group, responses)),
    ...parallel.map(async ([index, item]) => {
      responses[index] = await runOne(deps, item);
    }),
    ...composed.map(async ([index, item]) => {
      responses[index] = await runOne(deps, item);
    }),
  ]);
  for (const [index, item] of transactional) {
    responses[index] = await runOne(deps, item);
  }
  return responses;
}

export type QueryBatchDbWrapOptions = {
  readonly lanes?: number;
};

export type MountQueryRoutesDeps = {
  readonly resolveAuth: (
    request: Request,
    sql?: SqlClient
  ) => Promise<SyncAppAuth | AuthErrorBody>;
  readonly getSql: () => SqlClient;
  readonly queries: QueryRegistry;
  readonly runners?: ResultRunnerRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly nextCheckpoint: () => string;
  readonly now: () => number;
  readonly strictQueryLimits?: boolean;
  readonly onQueryTruncated?: (clip: QueryTruncation) => void;
  readonly sharedQueryCache?: SharedQueryCache;
  readonly wrapQueryBatchDb?: (
    db: SqlClient,
    options?: QueryBatchDbWrapOptions
  ) => SqlClient;
};

type BatchTopicSeqState = {
  readonly batchTopicSeqs: Map<Topic, string | null>;
  readonly batchTopicSeqPromises: Map<Topic, Promise<string | null>>;
};

type BuildRunQueryDepsArgs = {
  readonly deps: MountQueryRoutesDeps;
  readonly scopedDb: SqlClient;
  readonly auth: SyncAppAuth;
  readonly now: () => Date;
  readonly topicSeqState: BatchTopicSeqState | undefined;
};

function buildRunQueryDeps({
  deps,
  scopedDb,
  auth,
  now,
  topicSeqState,
}: BuildRunQueryDepsArgs): RunQueryDeps {
  const db =
    deps.wrapQueryBatchDb === undefined
      ? scopedDb
      : deps.wrapQueryBatchDb(scopedDb);
  return {
    db,
    registry: deps.queries,
    ...(deps.runners === undefined ? {} : { runners: deps.runners }),
    ...(deps.composed === undefined ? {} : { composed: deps.composed }),
    auth: { ...auth, now },
    nextCheckpoint: deps.nextCheckpoint,
    ...(deps.strictQueryLimits === true ? { strictQueryLimits: true } : {}),
    ...(deps.onQueryTruncated === undefined
      ? {}
      : { onTruncated: deps.onQueryTruncated }),
    ...(deps.sharedQueryCache === undefined
      ? {}
      : {
          sharedQueryCache: deps.sharedQueryCache,
          batchTopicSeqs:
            topicSeqState?.batchTopicSeqs ?? new Map<Topic, string | null>(),
          batchTopicSeqPromises:
            topicSeqState?.batchTopicSeqPromises ??
            new Map<Topic, Promise<string | null>>(),
        }),
  };
}

function startWave1TopicSeqPrefetch(
  deps: MountQueryRoutesDeps,
  authDb: SqlClient,
  batchQueryNames: ReadonlySet<string> | undefined,
  parsed: ReturnType<typeof parseQueryBatchBody>
): BatchTopicSeqState | undefined {
  if (deps.sharedQueryCache === undefined || batchQueryNames === undefined) {
    return undefined;
  }
  const state: BatchTopicSeqState = {
    batchTopicSeqs: new Map<Topic, string | null>(),
    batchTopicSeqPromises: new Map<Topic, Promise<string | null>>(),
  };
  prefetchSharedTopicSeqs(
    { db: authDb, registry: deps.queries, ...state },
    batchQueryNames,
    parsed?.queries
  );
  return state;
}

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
  queries: MountQueryRoutesDeps['queries'],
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

function startWave1QueryPrefetches(
  deps: MountQueryRoutesDeps,
  authDb: SqlClient,
  parsed: ReturnType<typeof parseQueryBatchBody>
): readonly Promise<unknown>[] {
  if (parsed === null || parsed.queries.length === 0) return [];
  const pending: Promise<unknown>[] = [];
  for (const [name, paramsList] of collectPrefetchGroups(
    deps.queries,
    parsed.queries
  )) {
    const work = runOnePrefetch(deps.queries[name], authDb, paramsList);
    if (work !== undefined) pending.push(work);
  }
  return pending;
}

function batchQueryNamesOf(
  parsed: ReturnType<typeof parseQueryBatchBody>
): ReadonlySet<string> | undefined {
  if (parsed === null || parsed.queries.length === 0) return undefined;
  return new Set(parsed.queries.map((item) => item.name));
}

export function mountQueryRoutes(
  app: Hono<{ Variables: SyncSqlVariables }>,
  deps: MountQueryRoutesDeps
): void {
  const now = (): Date => new Date(deps.now());
  app.post('/query', syncBodyCap(MAX_QUERY_BODY_BYTES), async (c) => {
    const requestSql = resolveRequestSql(c, deps.getSql);
    const scopedDb = withScopedRequestCache(
      requestSql,
      getRequestReadScope(requestSql)
    );
    const protocolErr = assertSyncProtocol(c.req.raw);
    if (protocolErr !== null) return c.json(protocolErr, 401);
    const cached = takeParsedQueryBatch(c.req.raw);
    const parsed =
      cached ?? parseQueryBatchBody(await c.req.json().catch(() => null));
    const batchQueryNames = batchQueryNamesOf(parsed);
    if (batchQueryNames !== undefined) {
      requestReadSharing.setBatchQueryNames(scopedDb, batchQueryNames);
    }
    const authDb = deps.wrapQueryBatchDb?.(scopedDb, { lanes: 1 }) ?? scopedDb;
    const topicSeqState = startWave1TopicSeqPrefetch(
      deps,
      authDb,
      batchQueryNames,
      parsed
    );
    const wave1Prefetches = startWave1QueryPrefetches(deps, authDb, parsed);
    const auth = await deps.resolveAuth(c.req.raw, authDb);
    if (isAuthErrorBody(auth)) {
      const settling: Promise<unknown>[] = [...wave1Prefetches];
      if (topicSeqState !== undefined) {
        settling.push(...topicSeqState.batchTopicSeqPromises.values());
      }
      if (settling.length > 0) {
        await Promise.allSettled(settling);
      }
      return c.json(auth, 401);
    }
    if (parsed === null) {
      return c.json({ status: 'denied' as const }, 400);
    }
    const runDeps = buildRunQueryDeps({
      deps,
      scopedDb,
      auth,
      now,
      topicSeqState,
    });
    const responses = await runBatch(runDeps, parsed.queries);
    assert.equals(
      responses.length,
      parsed.queries.length,
      'query batch response count'
    );
    return c.json({ responses }, 200);
  });
}
