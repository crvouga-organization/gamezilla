import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type {
  QueryCtx,
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import {
  DEFAULT_QUERY_LIMIT,
  isResultQuery,
} from '@platform/sync-engine-shared/queries-types';
import { parseQueryParams } from '@platform/sync-engine-shared/standard-schema';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { answerWithBookmark, type ChangesBehind } from './bookmarked-query';
import { toRowQuery } from './enforce-query-sql';
import {
  runGroupedQueryWith,
  type SpeculativeRun,
  startSpeculativeRun,
} from './run-grouped-query';
import type { ComposedQueryEnv } from './run-result-query';
import { runResultQuery } from './run-result-query';
import {
  createSharedQueryCache,
  type QueryTables,
  type SharedQueryCache,
  type SharedQueryCacheEntry,
} from './shared-query-cache';
import { sharedTopicForParams } from './shared-topic-collect';
import {
  coldSnapshotTopic,
  hasWarmSharedCacheEntry,
  knownTopicSeq,
  prefetchSharedTopicSeqs,
  readSharedTopicSeq,
  sharedCacheKey,
  sharedTopicKey,
  snapshotEnforcedCtx,
} from './snapshot-topic-seq';

export {
  createSharedQueryCache,
  hasWarmSharedCacheEntry,
  prefetchSharedTopicSeqs,
  type SharedQueryCache,
  type SharedQueryCacheEntry,
};

export type RunQueryInput = {
  readonly name: string;
  readonly params: unknown;
  readonly lastHash?: string | undefined;
  readonly bookmark?: string | undefined;
  readonly checkpoint?: string | undefined;
  readonly version?: number | undefined;
  readonly period?: string | undefined;
};

type RunQueryAuth = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
  readonly now: () => Date;
  readonly authenticatedAtMs?: number;
};

export type RunQueryDeps = {
  readonly db: Pick<SqlClient, 'query'> &
    Partial<Pick<SqlClient, 'transaction' | 'run'>> & {
      readonly dbScope?: { readonly schema: string };
    };
  readonly registry: QueryRegistry;
  readonly runners?: ResultRunnerRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly auth: RunQueryAuth;
  readonly nextCheckpoint: () => string;
  readonly strictQueryLimits?: boolean;
  readonly onTruncated?: (clip: QueryTruncation) => void;
  readonly sharedQueryCache?: SharedQueryCache;
  readonly batchTopicSeqs?: Map<Topic, string | null>;
  readonly batchTopicSeqPromises?: Map<Topic, Promise<string | null>>;
  readonly changesBehindBookmarks?: ChangesBehind;
};

export type QueryTruncation = {
  readonly queryName: string;
  readonly limit: number;
};

class QueryLimitExceeded extends Error {
  readonly queryName: string;
  readonly limit: number;

  constructor(queryName: string, limit: number) {
    assert.nonEmptyString(
      queryName,
      'QueryLimitExceeded: queryName must be non-empty'
    );
    assert.nonNegativeInteger(
      limit,
      'QueryLimitExceeded: limit must be a non-negative integer'
    );
    super(
      `QueryLimitExceeded: query "${queryName}" exceeded hard limit ${String(limit)}`
    );
    this.name = 'QueryLimitExceeded';
    this.queryName = queryName;
    this.limit = limit;
  }
}

export async function runQuery(
  deps: RunQueryDeps,
  input: RunQueryInput
): Promise<QueryResponse> {
  const def = deps.registry[input.name];
  if (def === undefined) {
    return { status: 'denied' };
  }
  if (isResultQuery(def)) {
    const runner = deps.runners?.[def.name];
    assert.defined(runner, `Result query ${def.name}: no server runner`);
    return runResultQuery(deps, runner, input);
  }
  return runDefinedQuery(deps, def, input);
}

function authEnv(auth: RunQueryAuth): QueryCtx['env'] {
  return {
    actorId: auth.actorId,
    deviceId: auth.deviceId,
    accountId: auth.accountId,
    isAnon: auth.isAnon,
    now: auth.now,
    ...(auth.authenticatedAtMs === undefined
      ? {}
      : { authenticatedAtMs: auth.authenticatedAtMs }),
  };
}

async function isAuthorized(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  asked: Pick<QueryCtx, 'env' | 'bookmark'>,
  params: unknown
): Promise<boolean> {
  if (def.authorize === undefined) {
    return def.allowAnon === true || deps.auth.actorId.length > 0;
  }
  const ctx: QueryCtx = {
    ...asked,
    db: propagateRequestMeta(deps.db, {
      query: (query: Sql<unknown>) => deps.db.query(toRowQuery(query)),
    }),
  };
  return def.authorize(ctx, params);
}

function enforceQueryLimit(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  tables: QueryTables,
  limit: number
): boolean {
  let total = 0;
  for (const rows of Object.values(tables)) {
    total += rows.length;
  }
  if (total <= limit) return false;
  if (deps.strictQueryLimits === true && def.limitIsDefault === true) {
    throw new QueryLimitExceeded(def.name, limit);
  }
  deps.onTruncated?.({ queryName: def.name, limit });
  return true;
}

function responseFromCached(
  entry: SharedQueryCacheEntry,
  lastHash: string | undefined,
  checkpoint: string
): QueryResponse {
  if (lastHash !== undefined && lastHash === entry.hash) {
    return { status: 'not_modified' };
  }
  return {
    status: 'ok',
    checkpoint,
    hash: entry.hash,
    tables: entry.tables,
  };
}

type SharedCacheContext = {
  readonly cache: SharedQueryCache;
  readonly key: string;
  readonly topicKey: string;
  readonly seq: Promise<string | null>;
  readonly storeSeq: string | null;
};

export type SharedCacheResolution =
  | {
      readonly hit: SharedQueryCacheEntry;
      readonly write: SharedCacheContext;
    }
  | {
      readonly hit: null;
      readonly write: SharedCacheContext;
    };

async function resolveSharedCache(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  params: unknown,
  awaitSeqBeforeRun: boolean
): Promise<SharedCacheResolution | null> {
  const cache = deps.sharedQueryCache;
  const topic = sharedTopicForParams(def, params);
  if (cache === undefined || topic === undefined) return null;
  const key = sharedCacheKey(deps, def, params);
  const topicKey = sharedTopicKey(deps, topic);
  const knownSeq = knownTopicSeq(deps, def, topic);
  const existing = cache.get(key);
  const seqPromise = readSharedTopicSeq(deps, topic);
  if (!awaitSeqBeforeRun) {
    return {
      hit: null,
      write: { cache, key, topicKey, seq: seqPromise, storeSeq: knownSeq },
    };
  }
  const seq = await seqPromise;
  const write: SharedCacheContext = {
    cache,
    key,
    topicKey,
    seq: Promise.resolve(seq),
    storeSeq: seq,
  };
  if (existing !== undefined && seq !== null && existing.seq === seq) {
    return { hit: existing, write };
  }
  return { hit: null, write };
}

export async function mayReadQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: unknown
): Promise<boolean> {
  const paramsSchema = def.params;
  assert.defined(paramsSchema, `Query ${def.name}: params schema missing`);
  const params = await parseQueryParams(paramsSchema, input);
  return (
    params.ok &&
    (await isAuthorized(deps, def, { env: authEnv(deps.auth) }, params.value))
  );
}

export type PreparedQuery = {
  readonly params: unknown;
  readonly env: QueryCtx['env'];
  readonly limit: number;
  readonly shared: SharedCacheContext | null;
  readonly lastHash: string | undefined;
  readonly checkpoint: string;
  readonly bookmark?: Bookmark | undefined;
};

export type PreparedTablesResult = {
  readonly tables: QueryTables;
  readonly snapshotSeq: string | null;
};

async function finishQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: PreparedQuery,
  result: PreparedTablesResult
): Promise<QueryResponse> {
  const { limit, shared, lastHash, checkpoint } = prepared;
  const { tables, snapshotSeq } = result;
  const truncated = enforceQueryLimit(deps, def, tables, limit);
  const limited = applyHardLimit(tables, limit);
  const hash = hashQueryTables(limited);
  const cacheable = !truncated || def.limitIsDefault !== true;
  if (shared !== null) {
    const seq = await shared.seq;
    if (snapshotSeq !== null) {
      shared.cache.setTopicSeq?.(shared.topicKey, snapshotSeq);
    }
    if (seq !== null) {
      shared.cache.setTopicSeq?.(shared.topicKey, seq);
      const verifiedSeq = shared.storeSeq ?? snapshotSeq;
      if (cacheable && verifiedSeq !== null && seq === verifiedSeq) {
        shared.cache.set(shared.key, {
          seq,
          hash,
          tables: limited,
          ...(truncated ? { truncated: true } : {}),
        });
      }
    }
  }
  const response = responseFromCached(
    { seq: '', hash, tables: limited },
    lastHash,
    checkpoint
  );
  return withSnapshotPosition(response, def, prepared.params, {
    truncated,
    snapshotSeq,
  });
}

function withSnapshotPosition(
  response: QueryResponse,
  def: QueryDef<unknown>,
  params: unknown,
  {
    truncated,
    snapshotSeq,
  }: { readonly truncated: boolean; readonly snapshotSeq: string | null }
): QueryResponse {
  if (
    truncated ||
    snapshotSeq === null ||
    response.status !== 'ok' ||
    !('tables' in response)
  )
    return response;
  const topic = sharedTopicForParams(def, params);
  return topic === undefined
    ? response
    : { ...response, snapshotPosition: { topic, number: snapshotSeq } };
}

async function runPreparedWithSnapshot(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: Pick<PreparedQuery, 'env' | 'limit' | 'params' | 'bookmark'>
): Promise<PreparedTablesResult> {
  const { bookmark, env, limit, params } = prepared;
  const { ctx, snapshotSeq } = snapshotEnforcedCtx(
    deps.db,
    env,
    limit,
    coldSnapshotTopic(deps, def, params)
  );
  const tables = await def.run(
    bookmark === undefined ? ctx : { ...ctx, bookmark },
    params
  );
  return { tables, snapshotSeq: snapshotSeq() };
}

async function resolveDefinedTables(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: PreparedQuery,
  speculative: Promise<SpeculativeRun<PreparedTablesResult>> | undefined
): Promise<PreparedTablesResult> {
  if (speculative === undefined) {
    return runPreparedWithSnapshot(deps, def, prepared);
  }
  const outcome = await speculative;
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}

type ParsedQuery = Pick<PreparedQuery, 'params' | 'env' | 'limit' | 'bookmark'>;

function runDirectDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput,
  parsed: ParsedQuery
): Promise<QueryResponse> {
  if (!(def.allowAnon === true || deps.auth.actorId.length > 0)) {
    return Promise.resolve({ status: 'denied' });
  }
  const sharedPromise = resolveSharedCache(deps, def, parsed.params, false);
  const tablesPromise = runPreparedWithSnapshot(deps, def, parsed);
  return Promise.all([sharedPromise, tablesPromise]).then(([shared, result]) =>
    finishQuery(
      deps,
      def,
      {
        ...parsed,
        shared: shared?.write ?? null,
        lastHash: input.lastHash,
        checkpoint: deps.nextCheckpoint(),
      },
      result
    )
  );
}

async function runGatedDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput,
  parsed: ParsedQuery & { readonly warm: boolean }
): Promise<QueryResponse> {
  const { params, env, limit, warm } = parsed;
  const authPromise = isAuthorized(
    deps,
    def,
    parsed.bookmark === undefined
      ? { env }
      : { env, bookmark: parsed.bookmark },
    params
  );
  const sharedPromise = resolveSharedCache(deps, def, params, warm);
  const speculative = warm
    ? undefined
    : startSpeculativeRun(() => runPreparedWithSnapshot(deps, def, parsed));
  const [authorized, shared] = await Promise.all([authPromise, sharedPromise]);
  if (!authorized) {
    await speculative;
    return { status: 'denied' };
  }
  const checkpoint = deps.nextCheckpoint();
  if (shared !== null && shared.hit !== null) {
    await speculative;
    if (shared.hit.truncated === true) {
      deps.onTruncated?.({ queryName: def.name, limit });
    }
    return responseFromCached(shared.hit, input.lastHash, checkpoint);
  }
  const prepared: PreparedQuery = {
    params,
    env,
    limit,
    bookmark: parsed.bookmark,
    shared: shared?.write ?? null,
    lastHash: input.lastHash,
    checkpoint,
  };
  const result = await resolveDefinedTables(deps, def, prepared, speculative);
  return finishQuery(deps, def, prepared, result);
}

async function runDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput
): Promise<QueryResponse> {
  const paramsSchema = def.params;
  assert.defined(paramsSchema, `Query ${def.name}: params schema missing`);
  const parsedParams = await parseQueryParams(paramsSchema, input.params);
  if (!parsedParams.ok) return { status: 'denied' };
  const params = parsedParams.value;
  const limit = def.limit ?? DEFAULT_QUERY_LIMIT;
  const env = authEnv(deps.auth);
  const warm = hasWarmSharedCacheEntry(deps, def, params);
  const answer = (bookmark?: Bookmark): Promise<QueryResponse> => {
    const parsed = { params, env, limit, bookmark };
    return def.authorize === undefined && !warm
      ? runDirectDefinedQuery(deps, def, input, parsed)
      : runGatedDefinedQuery(deps, def, input, { ...parsed, warm });
  };
  const { changesBehindBookmarks: changesBehind } = deps;
  if (
    def.bookmark === undefined ||
    input.bookmark === undefined ||
    changesBehind === undefined
  )
    return answer();
  return answerWithBookmark({
    changesBehind,
    bookmark: def.bookmark,
    limit,
    held: input.bookmark,
    nowMs: env.now().getTime(),
    answer,
  });
}

const GROUPED_QUERY_HELPERS = {
  authEnv,
  snapshotEnforcedCtx: (
    deps: RunQueryDeps,
    env: QueryCtx['env'],
    limit: number,
    topic: Topic | undefined
  ) => snapshotEnforcedCtx(deps.db, env, limit, topic),
  coldSnapshotTopic,
  isAuthorized,
  hasWarmSharedCacheEntry,
  resolveSharedCache,
  responseFromCached,
  runPreparedWithSnapshot,
};

export async function runGroupedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  inputs: readonly RunQueryInput[]
): Promise<QueryResponse[]> {
  const { preparations, together } = await runGroupedQueryWith(
    GROUPED_QUERY_HELPERS,
    deps,
    def,
    inputs
  );
  let next = 0;
  return Promise.all(
    preparations.map((preparation) => {
      if ('response' in preparation) return preparation.response;
      const tables = together[next++];
      assert.defined(tables, `Query ${def.name}: request left unanswered`);
      return finishQuery(deps, def, preparation.prepared, tables);
    })
  );
}
