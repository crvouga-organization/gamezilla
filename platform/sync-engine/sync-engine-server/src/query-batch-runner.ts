import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { RetryableQueryError } from '@platform/sync-engine-shared/define-query';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { parseParamsSync } from '@platform/sync-engine-shared/standard-schema';
import type { ChangesBehind } from './bookmarked-query';
import type { QueryBatchItem } from './parse-batch-body';
import {
  hasWarmSharedCacheEntry,
  type QueryTruncation,
  type RunQueryInput,
  runGroupedQuery,
  runQuery,
  type SharedQueryCache,
  type SharedQueryCacheEntry,
} from './run-query';
import type { ComposedQueryEnv } from './run-result-query';
import type { SyncAppAuth } from './sync-app-auth';

export type BatchRunQueryDeps = {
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
  readonly changesBehindBookmarks?: ChangesBehind;
};

export type BatchTopicSeqState = {
  readonly batchTopicSeqs: Map<Topic, string | null>;
  readonly batchTopicSeqPromises: Map<Topic, Promise<string | null>>;
};

type IndexedItem = readonly [number, QueryBatchItem];
export type BatchResponse = Awaited<ReturnType<typeof runOne>>;
type BatchRegistryDeps = Pick<BatchRunQueryDeps, 'registry' | 'runners'>;

function queryInput(body: QueryBatchItem): RunQueryInput {
  return {
    name: body.name,
    params: body.params,
    ...(body.lastHash !== undefined ? { lastHash: body.lastHash } : {}),
    ...(body.bookmark !== undefined ? { bookmark: body.bookmark } : {}),
    ...(body.checkpoint !== undefined ? { checkpoint: body.checkpoint } : {}),
    ...(body.version !== undefined ? { version: body.version } : {}),
    ...(body.period !== undefined ? { period: body.period } : {}),
  };
}

async function runOne(deps: BatchRunQueryDeps, body: QueryBatchItem) {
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

function groupedDef(deps: BatchRegistryDeps, item: QueryBatchItem) {
  const def = deps.registry[item.name];
  if (def === undefined || isResultQuery(def)) return undefined;
  return def.runMany === undefined ? undefined : def;
}

async function runGroup(
  deps: BatchRunQueryDeps,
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

function isComposed(deps: BatchRegistryDeps, item: QueryBatchItem): boolean {
  return deps.runners?.[item.name]?.compose !== undefined;
}

function needsSnapshotTransaction(
  deps: BatchRegistryDeps,
  item: QueryBatchItem
): boolean {
  const def = deps.registry[item.name];
  if (def === undefined || !isResultQuery(def)) return false;
  const runner = deps.runners?.[item.name];
  return runner?.compose === undefined && runner?.singleStatement !== true;
}

export type PartitionedBatch = {
  readonly groups: Map<string, IndexedItem[]>;
  readonly parallel: IndexedItem[];
  readonly composed: IndexedItem[];
  readonly transactional: IndexedItem[];
};

export function partitionQueryBatch(
  deps: BatchRegistryDeps,
  items: readonly QueryBatchItem[]
): PartitionedBatch {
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
  return { groups, parallel, composed, transactional };
}

export async function runReadOnlyPartition(
  deps: BatchRunQueryDeps,
  part: Pick<PartitionedBatch, 'groups' | 'parallel'>,
  responses: BatchResponse[]
): Promise<void> {
  await Promise.all([
    ...[...part.groups.values()].map((group) =>
      runGroup(deps, group, responses)
    ),
    ...part.parallel.map(async ([index, item]) => {
      responses[index] = await runOne(deps, item);
    }),
  ]);
}

export async function runPostAuthPartition(
  deps: BatchRunQueryDeps,
  part: Pick<PartitionedBatch, 'composed' | 'transactional'>,
  responses: BatchResponse[]
): Promise<void> {
  if (part.composed.length > 0) {
    await Promise.all(
      part.composed.map(async ([index, item]) => {
        responses[index] = await runOne(deps, item);
      })
    );
  }
  for (const [index, item] of part.transactional) {
    responses[index] = await runOne(deps, item);
  }
}

export async function runQueryBatch(
  deps: BatchRunQueryDeps,
  items: readonly QueryBatchItem[]
): Promise<BatchResponse[]> {
  const responses = new Array<BatchResponse>(items.length);
  const part = partitionQueryBatch(deps, items);
  await Promise.all([
    runReadOnlyPartition(deps, part, responses),
    ...part.composed.map(async ([index, item]) => {
      responses[index] = await runOne(deps, item);
    }),
  ]);
  for (const [index, item] of part.transactional) {
    responses[index] = await runOne(deps, item);
  }
  return responses;
}

export function sameQueryAuth(a: SyncAppAuth, b: SyncAppAuth): boolean {
  return (
    a.actorId === b.actorId &&
    a.deviceId === b.deviceId &&
    a.accountId === b.accountId &&
    a.isAnon === b.isAnon &&
    a.authenticatedAtMs === b.authenticatedAtMs
  );
}

export function allItemsWarmInSharedCache(
  deps: {
    readonly queries: QueryRegistry;
    readonly sharedQueryCache?: SharedQueryCache | undefined;
  },
  db: SqlClient,
  items: readonly QueryBatchItem[]
): boolean {
  if (deps.sharedQueryCache === undefined || items.length === 0) return false;
  for (const item of items) {
    const def = deps.queries[item.name];
    if (
      def === undefined ||
      isResultQuery(def) ||
      def.sharedCacheTopic === undefined
    ) {
      return false;
    }
    try {
      const parsedParams = parseParamsSync(def, item.params);
      if (
        !hasWarmSharedCacheEntry(
          { db, sharedQueryCache: deps.sharedQueryCache },
          def,
          parsedParams
        )
      ) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function deferredSharedCache(inner: SharedQueryCache): {
  readonly cache: SharedQueryCache;
  readonly commit: () => void;
} {
  const writes: Array<readonly [string, SharedQueryCacheEntry]> = [];
  const topicWrites: Array<readonly [string, string]> = [];
  return {
    cache: {
      get: (key) => inner.get(key),
      set: (key, entry) => {
        writes.push([key, entry]);
      },
      getTopicSeq: (topicKey) => inner.getTopicSeq?.(topicKey),
      setTopicSeq: (topicKey, seq) => {
        topicWrites.push([topicKey, seq]);
      },
      clear: () => {
        writes.length = 0;
        topicWrites.length = 0;
      },
    },
    commit: () => {
      for (const [topicKey, seq] of topicWrites) {
        inner.setTopicSeq?.(topicKey, seq);
      }
      for (const [key, entry] of writes) inner.set(key, entry);
    },
  };
}
