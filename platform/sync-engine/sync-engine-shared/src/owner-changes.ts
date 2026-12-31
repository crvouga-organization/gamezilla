import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { Mutation } from './mutations-types';
import type { QueryContract, QueryHeldCtx } from './queries-types';
import { isResultQuery } from './queries-types';

const OWNER_TOPIC_PREFIX = 'user:';
const UNNAMED_TABLES = '*';

export type TopicChanges = ReadonlyMap<Topic, ReadonlySet<string>>;

export function topicRowId(topic: string): string {
  return topic;
}

export function ownerTopic(actorId: string): Topic {
  assert.nonEmptyString(actorId, 'an owner topic needs a person');
  return `${OWNER_TOPIC_PREFIX}${actorId}`;
}

export function changesTo(
  topics: Iterable<Topic>,
  tables: readonly string[] = []
): TopicChanges {
  const changed = new Set(tables);
  return new Map([...topics].map((topic) => [topic, changed]));
}

export function changesToOwners(
  ownerIds: readonly string[],
  tables: readonly string[]
): TopicChanges {
  assert.nonEmptyArray(tables, 'a change to owners names its tables');
  return changesTo(
    ownerIds.filter((id) => id.length > 0).map(ownerTopic),
    tables
  );
}

export function ownerChangeIds(
  topic: Topic,
  tables: ReadonlySet<string>
): readonly string[] {
  if (!topic.startsWith(OWNER_TOPIC_PREFIX)) return [];
  const names = tables.size === 0 ? [UNNAMED_TABLES] : [...tables];
  return names.map((table) => `${topic}#${table}`);
}

export function ownerChangeIdsRead(
  actorId: string,
  tables: readonly string[]
): readonly string[] {
  return ownerChangeIds(
    ownerTopic(actorId),
    new Set([UNNAMED_TABLES, ...tables])
  );
}

export function unannouncedChanges(
  happened: TopicChanges,
  announced: TopicChanges
): TopicChanges {
  const missed = new Map<Topic, ReadonlySet<string>>();
  for (const [topic, tables] of happened) {
    const known = announced.get(topic);
    const left = [...tables].filter((table) => known?.has(table) !== true);
    if (known === undefined || left.length > 0)
      missed.set(topic, new Set(left));
  }
  return missed;
}

export async function isHeldByNewOwner(
  query: QueryContract | undefined,
  ctx: QueryHeldCtx,
  params: unknown
): Promise<boolean> {
  if (query === undefined || isResultQuery(query)) return false;
  if (query.changesWith === 'owner') return true;
  const held = query.heldByNewOwner;
  if (held === undefined) return false;
  return held === true || (await held(ctx, params));
}

export function concernsOnlyOwner(
  mutation: Mutation<unknown> | undefined
): boolean {
  return mutation?.concerns === 'owner' && mutation.requiresOnline !== true;
}
