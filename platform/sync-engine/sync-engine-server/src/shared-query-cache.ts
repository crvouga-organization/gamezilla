import type { QueryDef } from '@platform/sync-engine-shared/queries-types';

export type QueryTables = Awaited<ReturnType<QueryDef<unknown>['run']>>;

export type SharedQueryCacheEntry = {
  readonly seq: string;
  readonly hash: string;
  readonly tables: QueryTables;
  readonly truncated?: boolean;
};

export type SharedQueryCache = {
  get(key: string): SharedQueryCacheEntry | undefined;
  set(key: string, entry: SharedQueryCacheEntry): void;
  getTopicSeq?(topicKey: string): string | undefined;
  setTopicSeq?(topicKey: string, seq: string): void;
  clear(): void;
};

const SHARED_QUERY_CACHE_LIMIT = 512;

function isNewerTopicSeq(next: string, prev: string): boolean {
  if (next === prev) return false;
  if (/^\d+$/.test(next) && /^\d+$/.test(prev)) {
    return BigInt(next) > BigInt(prev);
  }
  return true;
}

export function createSharedQueryCache(
  maxEntries = SHARED_QUERY_CACHE_LIMIT
): SharedQueryCache {
  const entries = new Map<string, SharedQueryCacheEntry>();
  const topicSeqs = new Map<string, string>();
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
    getTopicSeq(topicKey) {
      const hit = topicSeqs.get(topicKey);
      if (hit === undefined) return undefined;
      topicSeqs.delete(topicKey);
      topicSeqs.set(topicKey, hit);
      return hit;
    },
    setTopicSeq(topicKey, seq) {
      const prev = topicSeqs.get(topicKey);
      if (prev !== undefined && !isNewerTopicSeq(seq, prev)) return;
      if (prev !== undefined) topicSeqs.delete(topicKey);
      else if (topicSeqs.size >= maxEntries) {
        const oldest = topicSeqs.keys().next().value;
        if (oldest !== undefined) topicSeqs.delete(oldest);
      }
      topicSeqs.set(topicKey, seq);
    },
    clear() {
      entries.clear();
      topicSeqs.clear();
    },
  };
}
