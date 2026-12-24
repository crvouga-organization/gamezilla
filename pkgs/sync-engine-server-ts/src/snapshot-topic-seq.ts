import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import {
  getSnapshotCompanion,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { canonicalJson } from '@pkgs/sync-engine-shared-ts/canonical';
import type {
  QueryCtx,
  QueryDef,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import { topicRowId } from '@pkgs/sync-engine-shared-ts/tables';
import { enforceEntitySql } from './enforce-query-sql';
import type { SharedQueryCache } from './shared-query-cache';
import {
  collectTopicsFromItems,
  collectTopicsFromNames,
  sharedTopicForParams,
} from './shared-topic-collect';

export type SharedTopicDb = Pick<SqlClient, 'query'> & {
  readonly dbScope?: { readonly schema: string };
};

export type SharedTopicDeps = {
  readonly db: SharedTopicDb;
  readonly sharedQueryCache?: SharedQueryCache;
  readonly batchTopicSeqs?: Map<Topic, string | null>;
  readonly batchTopicSeqPromises?: Map<Topic, Promise<string | null>>;
};

export type SnapshotEnforced = {
  readonly ctx: QueryCtx;
  readonly snapshotSeq: () => string | null;
};

function topicSeqQuery(
  topic: Topic
): Sql<{ readonly n: number | string | bigint }> {
  return sql<{ readonly n: number | string | bigint }>`
    SELECT n FROM sync_engine_topic_seq
    WHERE id = ${topicRowId(topic)} AND deleted_at IS NULL
  `;
}

function parseTopicSeqRows(
  rows: readonly { readonly n: number | string | bigint }[] | null
): string | null {
  if (rows === null) return null;
  const n = rows[0]?.n;
  return n === undefined || n === null ? null : String(n);
}

export function sharedCacheKey(
  deps: Pick<SharedTopicDeps, 'db'>,
  def: QueryDef<unknown>,
  params: unknown
): string {
  const schema = deps.db.dbScope?.schema ?? 'default';
  return `${schema}\0${def.name}\0${canonicalJson(params)}`;
}

export function sharedTopicKey(
  deps: Pick<SharedTopicDeps, 'db'>,
  topic: Topic
): string {
  const schema = deps.db.dbScope?.schema ?? 'default';
  return `${schema}\0${topic}`;
}

export function hasWarmSharedCacheEntry(
  deps: Pick<SharedTopicDeps, 'db' | 'sharedQueryCache'>,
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

export function knownTopicSeq(
  deps: Pick<SharedTopicDeps, 'db' | 'sharedQueryCache' | 'batchTopicSeqs'>,
  def: QueryDef<unknown>,
  topic: Topic
): string | null {
  const batchSeq =
    def.prefetch === undefined ? deps.batchTopicSeqs?.get(topic) : undefined;
  return batchSeq !== undefined
    ? batchSeq
    : (deps.sharedQueryCache?.getTopicSeq?.(sharedTopicKey(deps, topic)) ??
        null);
}

export function coldSnapshotTopic(
  deps: Pick<SharedTopicDeps, 'db' | 'sharedQueryCache' | 'batchTopicSeqs'>,
  def: QueryDef<unknown>,
  params: unknown
): Topic | undefined {
  if (
    deps.sharedQueryCache === undefined ||
    getSnapshotCompanion(deps.db) === undefined
  ) {
    return undefined;
  }
  const topic = sharedTopicForParams(def, params);
  if (topic === undefined) return undefined;
  return knownTopicSeq(deps, def, topic) === null ? topic : undefined;
}

export async function readSharedTopicSeq(
  deps: Pick<
    SharedTopicDeps,
    'db' | 'batchTopicSeqs' | 'batchTopicSeqPromises'
  >,
  topic: Topic
): Promise<string | null> {
  const cached = deps.batchTopicSeqs?.get(topic);
  if (cached !== undefined) return cached;
  const inFlight = deps.batchTopicSeqPromises?.get(topic);
  if (inFlight !== undefined) return inFlight;
  const pending = (async (): Promise<string | null> => {
    try {
      const rows = await deps.db.query(topicSeqQuery(topic));
      const seq = parseTopicSeqRows(rows);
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
    SharedTopicDeps,
    'db' | 'batchTopicSeqs' | 'batchTopicSeqPromises'
  > & { readonly registry: QueryRegistry },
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

function enforcedCtx(
  db: Pick<SqlClient, 'query'>,
  env: QueryCtx['env'],
  limit: number
): QueryCtx {
  return {
    db: propagateRequestMeta(db, {
      query: async (query: Sql<unknown>) =>
        db.query(enforceEntitySql(query, limit)),
    }),
    env,
  };
}

export function snapshotEnforcedCtx(
  db: Pick<SqlClient, 'query'>,
  env: QueryCtx['env'],
  limit: number,
  topic: Topic | undefined
): SnapshotEnforced {
  const reader = topic === undefined ? undefined : getSnapshotCompanion(db);
  if (reader === undefined || topic === undefined) {
    return { ctx: enforcedCtx(db, env, limit), snapshotSeq: () => null };
  }
  const companion = topicSeqQuery(topic);
  let state: 'none' | 'mismatch' | string = 'none';
  const ctx: QueryCtx = {
    db: propagateRequestMeta(db, {
      query: async (query: Sql<unknown>) => {
        const result = await reader(enforceEntitySql(query, limit), companion);
        const observed = parseTopicSeqRows(result.companion);
        if (observed === null) {
          state = 'mismatch';
        } else if (state === 'none') {
          state = observed;
        } else if (state !== observed) {
          state = 'mismatch';
        }
        return result.rows;
      },
    }),
    env,
  };
  return {
    ctx,
    snapshotSeq: () =>
      state === 'none' || state === 'mismatch' ? null : state,
  };
}
