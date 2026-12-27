import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import {
  isFiniteNumberArray,
  isRecord,
  type PageHighWater,
  type PageHighWaters,
  type PageMarks,
} from './metrics-aggregate-fold';

export type MetricsAggregateStorage = {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  list(options: {
    readonly prefix: string;
  }): Promise<ReadonlyMap<string, unknown>>;
  delete(keys: string[]): Promise<unknown>;
};

const MARKS_PREFIX = 'metrics:page-marks:v1:';
const SEEN_PREFIX = 'metrics:page-seen:v1:';
const PRUNED_AT_KEY = 'metrics:pages-pruned-at:v1';
const DAY_MS = 86_400_000;
const PAGE_RETENTION_MS = 30 * DAY_MS;
const CACHED_PAGES = 256;
const KEYS_PER_DELETE = 128;

function isPageHighWater(value: unknown): value is PageHighWater {
  if (!isRecord(value)) return false;
  if (value['kind'] === 'sum') return typeof value['value'] === 'number';
  return (
    value['kind'] === 'histogram' &&
    typeof value['count'] === 'number' &&
    typeof value['sum'] === 'number' &&
    isFiniteNumberArray(value['bucketCounts'])
  );
}

function parsePageMarks(value: unknown): PageMarks | undefined {
  if (!isRecord(value)) return undefined;
  const marks: PageMarks = {};
  for (const [series, mark] of Object.entries(value)) {
    if (isPageHighWater(mark)) marks[series] = mark;
  }
  return marks;
}

export async function loadPageMarks(
  storage: MetricsAggregateStorage,
  cache: PageHighWaters,
  pageIds: readonly string[]
): Promise<void> {
  const loaded = await Promise.all(
    pageIds.map(async (pageId) => ({
      pageId,
      marks:
        cache.get(pageId) ??
        parsePageMarks(await storage.get(`${MARKS_PREFIX}${pageId}`)),
    }))
  );
  for (const { pageId, marks } of loaded) {
    if (marks !== undefined && !cache.has(pageId)) cache.set(pageId, marks);
  }
}

export function pageMarkEntries(
  cache: PageHighWaters,
  pageIds: readonly string[],
  nowMs: number
): Record<string, unknown> {
  const entries: Record<string, unknown> = {};
  for (const pageId of pageIds) {
    const marks = cache.get(pageId);
    if (marks === undefined) continue;
    entries[`${MARKS_PREFIX}${pageId}`] = marks;
    entries[`${SEEN_PREFIX}${pageId}`] = nowMs;
  }
  return entries;
}

export function trimPageCache(
  cache: PageHighWaters,
  unsaved: ReadonlySet<string>
): void {
  for (const pageId of cache.keys()) {
    if (cache.size <= CACHED_PAGES) return;
    if (!unsaved.has(pageId)) cache.delete(pageId);
  }
}

export async function prunePageMarks(
  storage: MetricsAggregateStorage,
  cache: PageHighWaters,
  nowMs: number
): Promise<void> {
  const prunedAt = await storage.get(PRUNED_AT_KEY);
  if (typeof prunedAt === 'number' && nowMs - prunedAt < DAY_MS) return;
  const seen = await storage.list({ prefix: SEEN_PREFIX });
  const silent = [...seen]
    .filter(
      ([, at]) => typeof at !== 'number' || nowMs - at > PAGE_RETENTION_MS
    )
    .map(([key]) => key.slice(SEEN_PREFIX.length));
  const keys = silent.flatMap((pageId) => [
    `${MARKS_PREFIX}${pageId}`,
    `${SEEN_PREFIX}${pageId}`,
  ]);
  const batchCount = Math.ceil(keys.length / KEYS_PER_DELETE);
  assert.nonNegativeInteger(
    batchCount,
    'page mark delete batch count must be a non-negative integer'
  );
  const batches = Array.from({ length: batchCount }, (_, batch) =>
    keys.slice(batch * KEYS_PER_DELETE, (batch + 1) * KEYS_PER_DELETE)
  );
  for (const batch of batches) await storage.delete(batch);
  for (const pageId of silent) cache.delete(pageId);
  await storage.put({ [PRUNED_AT_KEY]: nowMs });
}

export const AGGREGATE_COMMIT_SPACING_MS = 1000;
const ENTRIES_PER_PUT = 128;
const NO_PAGES: ReadonlySet<string> = new Set();

type Commit = {
  readonly pageIds: Set<string>;
  readonly done: PromiseWithResolvers<void>;
};

function inPuts(entries: Record<string, unknown>): Record<string, unknown>[] {
  const all = Object.entries(entries);
  const puts = Math.ceil(all.length / ENTRIES_PER_PUT);
  assert.nonNegativeInteger(
    puts,
    'aggregate put count must be a non-negative integer'
  );
  return Array.from({ length: puts }, (_, index) =>
    Object.fromEntries(
      all.slice(index * ENTRIES_PER_PUT, (index + 1) * ENTRIES_PER_PUT)
    )
  );
}

export function createAggregateCommits(options: {
  readonly storage: MetricsAggregateStorage;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly highWater: PageHighWaters;
  readonly stateEntries: () => Record<string, unknown>;
}): (pageIds: readonly string[]) => Promise<void> {
  let next: Commit | undefined;
  let lastCommitAt = Number.NEGATIVE_INFINITY;

  const unsavedPages = (): ReadonlySet<string> => next?.pageIds ?? NO_PAGES;

  async function run(commit: Commit): Promise<void> {
    next = undefined;
    lastCommitAt = options.clock.now();
    try {
      const puts = inPuts({
        ...pageMarkEntries(
          options.highWater,
          [...commit.pageIds],
          lastCommitAt
        ),
        ...options.stateEntries(),
      });
      const stored = Promise.all(puts.map((put) => options.storage.put(put)));
      await stored;
      trimPageCache(options.highWater, unsavedPages());
      commit.done.resolve();
    } catch (error: unknown) {
      commit.done.reject(error);
    }
  }

  return (pageIds) => {
    if (next !== undefined) {
      for (const pageId of pageIds) next.pageIds.add(pageId);
      return next.done.promise;
    }
    const commit: Commit = {
      pageIds: new Set(pageIds),
      done: Promise.withResolvers<void>(),
    };
    next = commit;
    const waitMs =
      lastCommitAt + AGGREGATE_COMMIT_SPACING_MS - options.clock.now();
    if (waitMs <= 0) void run(commit);
    else options.timers.setTimeout(() => void run(commit), waitMs);
    return commit.done.promise;
  };
}
