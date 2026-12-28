import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';

import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import {
  ownerChangeIds,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import { topicRowId } from '@platform/sync-engine-shared/tables';

function numberedIds(changes: TopicChanges): string[] {
  const ids = new Set<string>();
  for (const [topic, tables] of changes) {
    ids.add(topicRowId(topic));
    for (const id of ownerChangeIds(topic, tables)) ids.add(id);
  }
  return [...ids].sort();
}

export async function allocateTopicPushSeqs(
  db: SqlClient,
  changes: TopicChanges,
  now: () => number,
  onFinalQuerySent?: () => void
): Promise<ReadonlyMap<Topic, string>> {
  const ids = numberedIds(changes);
  if (ids.length === 0) {
    onFinalQuerySent?.();
    return new Map();
  }
  const ts = managedUpdatedAtIso(now);
  const pending = db.query(sql<{
    topic: string;
    n: number | string | bigint;
  }>`
    INSERT INTO sync_engine_topic_seq (
      id, topic, n, created_at, updated_at, deleted_at
    )
    VALUES ${join(ids.map((id) => sql`(${id}, ${id}, 1, ${ts}, ${ts}, ${null})`))}
    ON CONFLICT (id) DO UPDATE
      SET n = sync_engine_topic_seq.n + CAST(1 AS BIGINT),
          updated_at = ${ts},
          deleted_at = NULL
    RETURNING topic, n
  `);
  onFinalQuerySent?.();
  const numbers = new Map(
    (await pending).map((row) => [row.topic, String(row.n)])
  );
  return new Map(
    [...changes.keys()]
      .sort()
      .map((topic) => [
        topic,
        present(numbers.get(topic), `the change number of ${topic}`),
      ])
  );
}
