import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { ResultRunnerRegistry } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
import {
  canonicalJson,
  hashQueryTables,
} from '@pkgs/sync-engine-shared-ts/canonical';
import type {
  QueryCtx,
  QueryDef,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import {
  DEFAULT_QUERY_LIMIT,
  isResultQuery,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import { topicRowId } from '@pkgs/sync-engine-shared-ts/tables';
import type { QueryResponse } from '@pkgs/sync-engine-shared-ts/v2';
import { enforceEntitySql, toRowQuery } from './enforce-query-sql';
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
import {
  collectTopicsFromItems,
  collectTopicsFromNames,
  sharedTopicForParams,
} from './shared-topic-collect';

export {
  createSharedQueryCache,
  type QueryTables,
  type SharedQueryCache,
  type SharedQueryCacheEntry,
};

export type RunQueryInput = {
  readonly name: string;
  readonly params: unknown;
  readonly lastHash?: string | undefined;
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

function enforcedCtx(
  deps: RunQueryDeps,
  env: QueryCtx['env'],
  limit: number
): QueryCtx {
  return {
    db: propagateRequestMeta(deps.db, {
      query: async (query: Sql<unknown>) =>
        deps.db.query(enforceEntitySql(query, limit)),
    }),
    env,
  };
}

async function isAuthorized(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  env: QueryCtx['env'],
  params: unknown
): Promise<boolean> {
  if (def.authorize === undefined) {
    return def.allowAnon === true || deps.auth.actorId.length > 0;
  }
  const ctx: QueryCtx = {
    db: propagateRequestMeta(deps.db, {
      query: (query: Sql<unknown>) => deps.db.query(toRowQuery(query)),
    }),
    env,
  };
  try {
    return await def.authorize(ctx, params);
  } catch {
    return false;
  }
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

function sharedCacheKey(
  deps: Pick<RunQueryDeps, 'db'>,
  def: QueryDef<unknown>,
  params: unknown
): string {
  const schema = deps.db.dbScope?.schema ?? 'default';
  return `${schema}\0${def.name}\0${canonicalJson(params)}`;
}

function sharedTopicKey(deps: Pick<RunQueryDeps, 'db'>, topic: Topic): string {
  const schema = deps.db.dbScope?.schema ?? 'default';
  return `${schema}\0${topic}`;
}

export function hasWarmSharedCacheEntry(
  deps: Pick<RunQueryDeps, 'db' | 'sharedQueryCache'>,
  def: QueryDef<unknown>,
  params: unknown
): boolean {
  if (
    deps.sharedQueryCache === undefined ||
    sharedTopicForParams(def, params) === undefined
  ) {
    return false;
  }
  return (
    deps.sharedQueryCache.get(sharedCacheKey(deps, def, params)) !== undefined
  );
}

async function readSharedTopicSeq(
  deps: Pick<RunQueryDeps, 'db' | 'batchTopicSeqs' | 'batchTopicSeqPromises'>,
  topic: Topic
): Promise<string | null> {
  const cached = deps.batchTopicSeqs?.get(topic);
  if (cached !== undefined) return cached;
  const inFlight = deps.batchTopicSeqPromises?.get(topic);
  if (inFlight !== undefined) return inFlight;
  const pending = (async (): Promise<string | null> => {
    try {
      const rows = await deps.db.query(
        sql<{ readonly n: number | string | bigint }>`
          SELECT n FROM sync_engine_topic_seq
          WHERE id = ${topicRowId(topic)} AND deleted_at IS NULL
        `
      );
      const n = rows[0]?.n;
      const seq = n === undefined || n === null ? null : String(n);
      deps.batchTopicSeqs?.set(topic, seq);
      return seq;
    } catch {
      deps.batchTopicSeqs?.set(topic, null);
      return null;
    }
  })();
  deps.batchTopicSeqPromises?.set(topic, pending);
  return pending;
}

export function prefetchSharedTopicSeqs(
  deps: Pick<
    RunQueryDeps,
    'db' | 'registry' | 'batchTopicSeqs' | 'batchTopicSeqPromises'
  >,
  queryNames: Iterable<string>,
  items?: readonly { readonly name: string; readonly params: unknown }[]
): void {
  const topics =
    items !== undefined
      ? collectTopicsFromItems(deps.registry, items)
      : collectTopicsFromNames(deps.registry, queryNames);
  for (const topic of topics) {
    void readSharedTopicSeq(deps, topic);
  }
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
  const batchSeq =
    def.prefetch === undefined ? deps.batchTopicSeqs?.get(topic) : undefined;
  const knownSeq =
    batchSeq !== undefined ? batchSeq : (cache.getTopicSeq?.(topicKey) ?? null);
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

export type PreparedQuery = {
  readonly params: unknown;
  readonly env: QueryCtx['env'];
  readonly limit: number;
  readonly shared: SharedCacheContext | null;
  readonly lastHash: string | undefined;
  readonly checkpoint: string;
};

async function finishQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: PreparedQuery,
  tables: QueryTables
): Promise<QueryResponse> {
  const { limit, shared, lastHash, checkpoint } = prepared;
  const truncated = enforceQueryLimit(deps, def, tables, limit);
  const limited = applyHardLimit(tables, limit);
  const hash = hashQueryTables(limited);
  const cacheable = !truncated || def.limitIsDefault !== true;
  if (shared !== null) {
    const seq = await shared.seq;
    if (seq !== null) {
      shared.cache.setTopicSeq?.(shared.topicKey, seq);
      if (cacheable && shared.storeSeq !== null && seq === shared.storeSeq) {
        shared.cache.set(shared.key, {
          seq,
          hash,
          tables: limited,
          ...(truncated ? { truncated: true } : {}),
        });
      }
    }
  }
  return responseFromCached(
    { seq: '', hash, tables: limited },
    lastHash,
    checkpoint
  );
}

function runPrepared(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: Pick<PreparedQuery, 'env' | 'limit' | 'params'>
): Promise<QueryTables> {
  const { env, limit, params } = prepared;
  return def.run(enforcedCtx(deps, env, limit), params);
}

async function resolveDefinedTables(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  prepared: PreparedQuery,
  speculative: Promise<SpeculativeRun<QueryTables>> | undefined
): Promise<QueryTables> {
  if (speculative === undefined) return runPrepared(deps, def, prepared);
  const outcome = await speculative;
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}

function runDirectDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput,
  parsed: {
    readonly params: unknown;
    readonly env: QueryCtx['env'];
    readonly limit: number;
  }
): Promise<QueryResponse> {
  if (!(def.allowAnon === true || deps.auth.actorId.length > 0)) {
    return Promise.resolve({ status: 'denied' });
  }
  const sharedPromise = resolveSharedCache(deps, def, parsed.params, false);
  const tablesPromise = runPrepared(deps, def, parsed);
  return Promise.all([sharedPromise, tablesPromise]).then(([shared, tables]) =>
    finishQuery(
      deps,
      def,
      {
        ...parsed,
        shared: shared?.write ?? null,
        lastHash: input.lastHash,
        checkpoint: deps.nextCheckpoint(),
      },
      tables
    )
  );
}

async function runGatedDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput,
  parsed: {
    readonly params: unknown;
    readonly env: QueryCtx['env'];
    readonly limit: number;
    readonly warm: boolean;
  }
): Promise<QueryResponse> {
  const { params, env, limit, warm } = parsed;
  const authPromise = isAuthorized(deps, def, env, params);
  const sharedPromise = resolveSharedCache(deps, def, params, warm);
  const speculative = warm
    ? undefined
    : startSpeculativeRun(() => runPrepared(deps, def, { params, env, limit }));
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
    shared: shared?.write ?? null,
    lastHash: input.lastHash,
    checkpoint,
  };
  const tables = await resolveDefinedTables(deps, def, prepared, speculative);
  return finishQuery(deps, def, prepared, tables);
}

async function runDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput
): Promise<QueryResponse> {
  const paramsSchema = def.params;
  assert.defined(paramsSchema, `Query ${def.name}: params schema missing`);
  const parsedParams = await parseStandardSchema(paramsSchema, input.params);
  if (!parsedParams.ok) return { status: 'denied' };
  const params = parsedParams.value;
  const limit = def.limit ?? DEFAULT_QUERY_LIMIT;
  const env = authEnv(deps.auth);
  const warm = hasWarmSharedCacheEntry(deps, def, params);
  if (def.authorize === undefined && !warm) {
    return runDirectDefinedQuery(deps, def, input, { params, env, limit });
  }
  return runGatedDefinedQuery(deps, def, input, { params, env, limit, warm });
}

const GROUPED_QUERY_HELPERS = {
  authEnv,
  enforcedCtx,
  isAuthorized,
  hasWarmSharedCacheEntry,
  resolveSharedCache,
  responseFromCached,
  runPrepared,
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
