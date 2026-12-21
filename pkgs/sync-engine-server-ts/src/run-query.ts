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
import {
  parseParamsSync,
  parseStandardSchema,
} from '@pkgs/sync-engine-shared-ts/standard-schema';
import { topicRowId } from '@pkgs/sync-engine-shared-ts/tables';
import type { QueryResponse } from '@pkgs/sync-engine-shared-ts/v2';
import { enforceEntitySql, toRowQuery } from './enforce-query-sql';
import type { ComposedQueryEnv } from './run-result-query';
import { runResultQuery } from './run-result-query';

export type RunQueryInput = {
  readonly name: string;
  readonly params: unknown;
  readonly lastHash?: string | undefined;
  readonly checkpoint?: string | undefined;
  readonly version?: number | undefined;
  readonly period?: string | undefined;
};

export type RunQueryAuth = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
  readonly now: () => Date;
  readonly authenticatedAtMs?: number;
};

export type SharedQueryCacheEntry = {
  readonly seq: string;
  readonly hash: string;
  readonly tables: QueryTables;
};

export type SharedQueryCache = {
  get(key: string): SharedQueryCacheEntry | undefined;
  set(key: string, entry: SharedQueryCacheEntry): void;
  clear(): void;
};

const SHARED_QUERY_CACHE_LIMIT = 512;

export function createSharedQueryCache(
  maxEntries = SHARED_QUERY_CACHE_LIMIT
): SharedQueryCache {
  const entries = new Map<string, SharedQueryCacheEntry>();
  return {
    get(key) {
      const hit = entries.get(key);
      if (hit === undefined) return undefined;
      entries.delete(key);
      entries.set(key, hit);
      return hit;
    },
    set(key, entry) {
      if (entries.has(key)) entries.delete(key);
      else if (entries.size >= maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key, entry);
    },
    clear() {
      entries.clear();
    },
  };
}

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

export class QueryLimitExceeded extends Error {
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

type QueryTables = Awaited<ReturnType<QueryDef<unknown>['run']>>;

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

export function hasWarmSharedCacheEntry(
  deps: Pick<RunQueryDeps, 'db' | 'sharedQueryCache'>,
  def: QueryDef<unknown>,
  params: unknown
): boolean {
  if (
    deps.sharedQueryCache === undefined ||
    def.sharedCacheTopic === undefined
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

function sharedTopicForParams(
  def: QueryDef<unknown>,
  params: unknown
): Topic | undefined {
  return def.sharedCacheTopicFor?.(params) ?? def.sharedCacheTopic;
}

function dynamicSharedTopicOf(
  def: QueryDef<unknown>,
  rawParams: unknown
): Topic | undefined {
  if (def.sharedCacheTopicFor === undefined) return def.sharedCacheTopic;
  try {
    return sharedTopicForParams(def, parseParamsSync(def, rawParams));
  } catch {
    return def.sharedCacheTopic;
  }
}

function collectTopicsFromItems(
  registry: QueryRegistry,
  items: readonly { readonly name: string; readonly params: unknown }[]
): Set<Topic> {
  const topics = new Set<Topic>();
  for (const item of items) {
    const def = registry[item.name];
    if (def === undefined || isResultQuery(def)) continue;
    const topic = dynamicSharedTopicOf(def, item.params);
    if (topic !== undefined) topics.add(topic);
  }
  return topics;
}

function collectTopicsFromNames(
  registry: QueryRegistry,
  queryNames: Iterable<string>
): Set<Topic> {
  const topics = new Set<Topic>();
  for (const name of queryNames) {
    const def = registry[name];
    if (
      def === undefined ||
      isResultQuery(def) ||
      def.sharedCacheTopic === undefined
    ) {
      continue;
    }
    topics.add(def.sharedCacheTopic);
  }
  return topics;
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
  readonly seq: Promise<string | null>;
};

type SharedCacheResolution =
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
  params: unknown
): Promise<SharedCacheResolution | null> {
  const cache = deps.sharedQueryCache;
  const topic = sharedTopicForParams(def, params);
  if (cache === undefined || topic === undefined) return null;
  const key = sharedCacheKey(deps, def, params);
  const existing = cache.get(key);
  const seqPromise = readSharedTopicSeq(deps, topic);
  if (existing === undefined) {
    return { hit: null, write: { cache, key, seq: seqPromise } };
  }
  const seq = await seqPromise;
  const write: SharedCacheContext = {
    cache,
    key,
    seq: Promise.resolve(seq),
  };
  if (seq !== null && existing.seq === seq) {
    return { hit: existing, write };
  }
  return { hit: null, write };
}

type PreparedQuery = {
  readonly params: unknown;
  readonly env: QueryCtx['env'];
  readonly limit: number;
  readonly shared: SharedCacheContext | null;
  readonly lastHash: string | undefined;
  readonly checkpoint: string;
};

type Preparation =
  | { readonly response: QueryResponse }
  | { readonly prepared: PreparedQuery };

async function prepareQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput
): Promise<Preparation> {
  const paramsSchema = def.params;
  assert.defined(paramsSchema, `Query ${def.name}: params schema missing`);
  const parsedParams = await parseStandardSchema(paramsSchema, input.params);
  if (!parsedParams.ok) return { response: { status: 'denied' } };
  const params = parsedParams.value;
  const limit = def.limit ?? DEFAULT_QUERY_LIMIT;
  const env = authEnv(deps.auth);
  const [authorized, shared] = await Promise.all([
    isAuthorized(deps, def, env, params),
    resolveSharedCache(deps, def, params),
  ]);
  if (!authorized) {
    return { response: { status: 'denied' } };
  }

  const checkpoint = deps.nextCheckpoint();
  const { lastHash } = input;
  if (shared !== null && shared.hit !== null) {
    return { response: responseFromCached(shared.hit, lastHash, checkpoint) };
  }
  return {
    prepared: {
      params,
      env,
      limit,
      shared: shared?.write ?? null,
      lastHash,
      checkpoint,
    },
  };
}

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
  if (!truncated && shared !== null) {
    const seq = await shared.seq;
    if (seq !== null) {
      shared.cache.set(shared.key, { seq, hash, tables: limited });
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
  prepared: PreparedQuery
): Promise<QueryTables> {
  const { env, limit, params } = prepared;
  return def.run(enforcedCtx(deps, env, limit), params);
}

async function runDefinedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  input: RunQueryInput
): Promise<QueryResponse> {
  const preparation = await prepareQuery(deps, def, input);
  if ('response' in preparation) return preparation.response;
  const { prepared } = preparation;
  const tables = await runPrepared(deps, def, prepared);
  return finishQuery(deps, def, prepared, tables);
}

async function readTogetherUnlessClipped(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  requests: readonly PreparedQuery[]
): Promise<readonly QueryTables[] | null> {
  const [first] = requests;
  if (first === undefined) return [];
  assert.defined(def.runMany, `Query ${def.name}: runMany missing`);
  const limit = first.limit * requests.length;
  const ctx = enforcedCtx(deps, first.env, limit);
  let clipped = false;
  const tables = await def.runMany(
    {
      env: ctx.env,
      db: propagateRequestMeta(deps.db, {
        query: async (query: Sql<unknown>) => {
          const rows = await ctx.db.query(query);
          if (rows.length > limit) clipped = true;
          return rows;
        },
      }),
    },
    requests.map((request) => request.params)
  );
  return clipped ? null : tables;
}

export async function runGroupedQuery(
  deps: RunQueryDeps,
  def: QueryDef<unknown>,
  inputs: readonly RunQueryInput[]
): Promise<QueryResponse[]> {
  const preparations = await Promise.all(
    inputs.map((input) => prepareQuery(deps, def, input))
  );
  const requests = preparations.flatMap((preparation) =>
    'prepared' in preparation ? [preparation.prepared] : []
  );
  const together =
    (await readTogetherUnlessClipped(deps, def, requests)) ??
    (await Promise.all(
      requests.map((request) => runPrepared(deps, def, request))
    ));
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
