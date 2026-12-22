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
import type {
  QueryContract,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import { isResultQuery } from '@pkgs/sync-engine-shared-ts/queries-types';
import { parseParamsSync } from '@pkgs/sync-engine-shared-ts/standard-schema';
import type { AuthErrorBody } from '@pkgs/sync-engine-shared-ts/v2';
import { MAX_QUERY_BODY_BYTES } from '@pkgs/sync-engine-shared-ts/v2';
import type { Context, Hono } from 'hono';
import { isAuthErrorBody } from './auth-error';
import { syncBodyCap } from './body-cap';
import { toRowQuery } from './enforce-query-sql';
import type { QueryBatchItem } from './parse-batch-body';
import { parseQueryBatchBody, takeParsedQueryBatch } from './parse-batch-body';
import {
  allItemsWarmInSharedCache,
  type BatchResponse,
  type BatchRunQueryDeps,
  type BatchTopicSeqState,
  deferredSharedCache,
  type PartitionedBatch,
  partitionQueryBatch,
  runPostAuthPartition,
  runQueryBatch,
  runReadOnlyPartition,
  sameQueryAuth,
} from './query-batch-runner';
import type { SyncSqlVariables } from './resolve-request-sql';
import { resolveRequestSql } from './resolve-request-sql';
import {
  prefetchSharedTopicSeqs,
  type QueryTruncation,
  type SharedQueryCache,
} from './run-query';
import type { ComposedQueryEnv } from './run-result-query';
import type { SyncAppAuth } from './sync-app-auth';
import { assertSyncProtocol } from './sync-protocol-gate';

export type QueryBatchDbWrapOptions = {
  readonly lanes?: number;
  readonly batchSize?: number;
};

export type MountQueryRoutesDeps = {
  readonly resolveAuth: (
    request: Request,
    sql?: SqlClient
  ) => Promise<SyncAppAuth | AuthErrorBody>;
  readonly resolveAuthHint?: (request: Request) => SyncAppAuth | undefined;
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

type BuildRunQueryDepsArgs = {
  readonly deps: MountQueryRoutesDeps;
  readonly db: SqlClient;
  readonly auth: SyncAppAuth;
  readonly now: () => Date;
  readonly topicSeqState: BatchTopicSeqState | undefined;
  readonly sharedQueryCache?: SharedQueryCache | undefined;
  readonly onTruncated?: ((clip: QueryTruncation) => void) | undefined;
};

function buildRunQueryDeps({
  deps,
  db,
  auth,
  now,
  topicSeqState,
  sharedQueryCache = deps.sharedQueryCache,
  onTruncated = deps.onQueryTruncated,
}: BuildRunQueryDepsArgs): BatchRunQueryDeps {
  return {
    db,
    registry: deps.queries,
    ...(deps.runners === undefined ? {} : { runners: deps.runners }),
    ...(deps.composed === undefined ? {} : { composed: deps.composed }),
    auth: { ...auth, now },
    nextCheckpoint: deps.nextCheckpoint,
    ...(deps.strictQueryLimits === true ? { strictQueryLimits: true } : {}),
    ...(onTruncated === undefined ? {} : { onTruncated }),
    ...(sharedQueryCache === undefined
      ? {}
      : {
          sharedQueryCache,
          batchTopicSeqs:
            topicSeqState?.batchTopicSeqs ?? new Map<Topic, string | null>(),
          batchTopicSeqPromises:
            topicSeqState?.batchTopicSeqPromises ??
            new Map<Topic, Promise<string | null>>(),
        }),
  };
}

type SpeculativeOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

type SpeculativeBatch = {
  readonly part: PartitionedBatch;
  readonly responses: BatchResponse[];
  readonly done: Promise<SpeculativeOutcome>;
  readonly commit: () => void;
};

function startSpeculativeBatch(args: {
  readonly deps: MountQueryRoutesDeps;
  readonly batchDb: SqlClient;
  readonly authHint: SyncAppAuth;
  readonly now: () => Date;
  readonly topicSeqState: BatchTopicSeqState | undefined;
  readonly items: readonly QueryBatchItem[];
}): SpeculativeBatch {
  const { deps, batchDb, authHint, now, topicSeqState, items } = args;
  const responses = new Array<BatchResponse>(items.length);
  const bufferedClips: QueryTruncation[] = [];
  const deferredCache =
    deps.sharedQueryCache === undefined
      ? undefined
      : deferredSharedCache(deps.sharedQueryCache);
  const runDeps = buildRunQueryDeps({
    deps,
    db: batchDb,
    auth: authHint,
    now,
    topicSeqState,
    sharedQueryCache: deferredCache?.cache,
    onTruncated:
      deps.onQueryTruncated === undefined
        ? undefined
        : (clip) => {
            bufferedClips.push(clip);
          },
  });
  const part = partitionQueryBatch(runDeps, items);
  const done: Promise<SpeculativeOutcome> = runReadOnlyPartition(
    runDeps,
    part,
    responses
  ).then(
    () => ({ ok: true }),
    (error: unknown) => ({ ok: false, error })
  );
  return {
    part,
    responses,
    done,
    commit: () => {
      deferredCache?.commit();
      for (const clip of bufferedClips) deps.onQueryTruncated?.(clip);
    },
  };
}

function wrapBatchDb(
  deps: MountQueryRoutesDeps,
  scopedDb: SqlClient,
  items: readonly QueryBatchItem[]
): SqlClient {
  if (deps.wrapQueryBatchDb === undefined) return scopedDb;
  return items.length <= 1 || allItemsWarmInSharedCache(deps, scopedDb, items)
    ? deps.wrapQueryBatchDb(scopedDb, { lanes: 1, batchSize: items.length })
    : deps.wrapQueryBatchDb(scopedDb, { batchSize: items.length });
}

async function settlePendingWave1(
  wave1Prefetches: readonly Promise<unknown>[],
  topicSeqState: BatchTopicSeqState | undefined,
  speculative?: SpeculativeBatch
): Promise<void> {
  const settling: Promise<unknown>[] = [...wave1Prefetches];
  if (topicSeqState !== undefined) {
    settling.push(...topicSeqState.batchTopicSeqPromises.values());
  }
  if (speculative !== undefined) settling.push(speculative.done);
  if (settling.length > 0) await Promise.allSettled(settling);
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

async function finishSpeculativeBatch(args: {
  readonly deps: MountQueryRoutesDeps;
  readonly wave1Db: SqlClient;
  readonly auth: SyncAppAuth;
  readonly now: () => Date;
  readonly topicSeqState: BatchTopicSeqState | undefined;
  readonly speculative: SpeculativeBatch;
}): Promise<BatchResponse[]> {
  const { deps, wave1Db, auth, now, topicSeqState, speculative } = args;
  const hasComposed = speculative.part.composed.length > 0;
  const hasTransactional = speculative.part.transactional.length > 0;
  const postAuthDeps =
    hasComposed || hasTransactional
      ? buildRunQueryDeps({
          deps,
          db: wave1Db,
          auth,
          now,
          topicSeqState,
        })
      : undefined;
  const composedDone: Promise<SpeculativeOutcome> | undefined =
    hasComposed && postAuthDeps !== undefined
      ? runPostAuthPartition(
          postAuthDeps,
          { composed: speculative.part.composed, transactional: [] },
          speculative.responses
        ).then(
          () => ({ ok: true }),
          (error: unknown) => ({ ok: false, error })
        )
      : undefined;
  const [outcome, composedOutcome] = await Promise.all([
    speculative.done,
    composedDone,
  ]);
  if (!outcome.ok) throw outcome.error;
  if (composedOutcome !== undefined && !composedOutcome.ok) {
    throw composedOutcome.error;
  }
  speculative.commit();
  if (hasTransactional && postAuthDeps !== undefined) {
    await runPostAuthPartition(
      postAuthDeps,
      { composed: [], transactional: speculative.part.transactional },
      speculative.responses
    );
  }
  return speculative.responses;
}

function startWave1Reads(args: {
  readonly request: Request;
  readonly deps: MountQueryRoutesDeps;
  readonly scopedDb: SqlClient;
  readonly parsed: ReturnType<typeof parseQueryBatchBody>;
  readonly batchQueryNames: ReadonlySet<string> | undefined;
  readonly now: () => Date;
}) {
  const { request, deps, scopedDb, parsed, batchQueryNames, now } = args;
  const items = parsed?.queries;
  const authHint =
    items !== undefined && items.length > 0
      ? deps.resolveAuthHint?.(request)
      : undefined;
  const wave1Db =
    authHint !== undefined && items !== undefined
      ? wrapBatchDb(deps, scopedDb, items)
      : (deps.wrapQueryBatchDb?.(scopedDb, { lanes: 1 }) ?? scopedDb);
  const topicSeqState = startWave1TopicSeqPrefetch(
    deps,
    wave1Db,
    batchQueryNames,
    parsed
  );
  const wave1Prefetches = startWave1QueryPrefetches(deps, wave1Db, parsed);
  const authPromise = deps.resolveAuth(request, wave1Db);
  const speculative =
    authHint !== undefined && items !== undefined && items.length > 0
      ? startSpeculativeBatch({
          deps,
          batchDb: wave1Db,
          authHint,
          now,
          topicSeqState,
          items,
        })
      : undefined;
  return {
    authHint,
    wave1Db,
    topicSeqState,
    wave1Prefetches,
    authPromise,
    speculative,
  };
}

async function resolveQueryResponses(args: {
  readonly deps: MountQueryRoutesDeps;
  readonly scopedDb: SqlClient;
  readonly wave1Db: SqlClient;
  readonly auth: SyncAppAuth;
  readonly authHint: SyncAppAuth | undefined;
  readonly now: () => Date;
  readonly topicSeqState: BatchTopicSeqState | undefined;
  readonly speculative: SpeculativeBatch | undefined;
  readonly items: readonly QueryBatchItem[];
}): Promise<BatchResponse[]> {
  const {
    deps,
    scopedDb,
    wave1Db,
    auth,
    authHint,
    now,
    topicSeqState,
    speculative,
    items,
  } = args;
  if (
    speculative !== undefined &&
    authHint !== undefined &&
    sameQueryAuth(auth, authHint)
  ) {
    return finishSpeculativeBatch({
      deps,
      wave1Db,
      auth,
      now,
      topicSeqState,
      speculative,
    });
  }
  if (speculative !== undefined) await speculative.done;
  const runDeps = buildRunQueryDeps({
    deps,
    db: wrapBatchDb(deps, scopedDb, items),
    auth,
    now,
    topicSeqState,
  });
  return runQueryBatch(runDeps, items);
}

type QueryExecutionOutcome =
  | { readonly kind: 'ok'; readonly responses: BatchResponse[] }
  | {
      readonly kind: 'error';
      readonly body: unknown;
      readonly status: 400 | 401;
    };

async function executeQueryPost(
  c: Context<{ Variables: SyncSqlVariables }>,
  deps: MountQueryRoutesDeps,
  now: () => Date,
  parsed: ReturnType<typeof parseQueryBatchBody>
): Promise<QueryExecutionOutcome> {
  const requestSql = resolveRequestSql(c, deps.getSql);
  const scopedDb = withScopedRequestCache(
    requestSql,
    getRequestReadScope(requestSql)
  );
  const batchQueryNames = batchQueryNamesOf(parsed);
  if (batchQueryNames !== undefined) {
    requestReadSharing.setBatchQueryNames(scopedDb, batchQueryNames);
  }
  const wave1 = startWave1Reads({
    request: c.req.raw,
    deps,
    scopedDb,
    parsed,
    batchQueryNames,
    now,
  });
  const auth = await wave1.authPromise;
  if (isAuthErrorBody(auth)) {
    await settlePendingWave1(
      wave1.wave1Prefetches,
      wave1.topicSeqState,
      wave1.speculative
    );
    return { kind: 'error', body: auth, status: 401 };
  }
  if (parsed === null) {
    return { kind: 'error', body: { status: 'denied' as const }, status: 400 };
  }
  const responses = await resolveQueryResponses({
    deps,
    scopedDb,
    wave1Db: wave1.wave1Db,
    auth,
    authHint: wave1.authHint,
    now,
    topicSeqState: wave1.topicSeqState,
    speculative: wave1.speculative,
    items: parsed.queries,
  });
  return { kind: 'ok', responses };
}

export function mountQueryRoutes(
  app: Hono<{ Variables: SyncSqlVariables }>,
  deps: MountQueryRoutesDeps
): void {
  const now = (): Date => new Date(deps.now());
  app.post('/query', syncBodyCap(MAX_QUERY_BODY_BYTES), async (c) => {
    const protocolErr = assertSyncProtocol(c.req.raw);
    if (protocolErr !== null) return c.json(protocolErr, 401);
    const cached = takeParsedQueryBatch(c.req.raw);
    const parsed =
      cached ?? parseQueryBatchBody(await c.req.json().catch(() => null));
    const outcome = await executeQueryPost(c, deps, now, parsed);
    if (outcome.kind === 'error') return c.json(outcome.body, outcome.status);
    const { responses } = outcome;
    assert.equals(
      responses.length,
      parsed?.queries.length ?? 0,
      'query batch response count'
    );
    return c.json({ responses }, 200);
  });
}
