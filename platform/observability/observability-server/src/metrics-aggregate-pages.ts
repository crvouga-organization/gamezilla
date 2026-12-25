import { assert } from '@pkgs/assert-root-shared-ts/singleton';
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

export function trimPageCache(cache: PageHighWaters): void {
  for (const pageId of cache.keys()) {
    if (cache.size <= CACHED_PAGES) return;
    cache.delete(pageId);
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
