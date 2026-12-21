import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type {
  QueryDef,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import { isResultQuery } from '@pkgs/sync-engine-shared-ts/queries-types';
import { parseParamsSync } from '@pkgs/sync-engine-shared-ts/standard-schema';

export function sharedTopicForParams(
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

export function collectTopicsFromItems(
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

export function collectTopicsFromNames(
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
