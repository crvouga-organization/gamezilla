import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';

const OWNER_TOPIC_PREFIX = 'user:';
const UNNAMED_TABLES = '*';

export type TopicChanges = ReadonlyMap<Topic, ReadonlySet<string>>;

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
    const left = known === undefined ? tables : tables.difference(known);
    if (known === undefined || left.size > 0) missed.set(topic, left);
  }
  return missed;
}
