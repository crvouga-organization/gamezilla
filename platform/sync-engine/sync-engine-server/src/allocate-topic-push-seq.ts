import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';

import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import { topicRowId } from '@platform/sync-engine-shared/tables';

export async function allocateTopicPushSeq(
  db: SqlClient,
  topic: Topic,
  now: () => number
): Promise<string> {
  const ts = managedUpdatedAtIso(now);
  const rows = await db.query(sql<{ n: number | string | bigint }>`
    INSERT INTO sync_engine_topic_seq (
      id, topic, n, created_at, updated_at, deleted_at
    )
    VALUES (
      ${topicRowId(topic)},
      ${topic},
      1,
      ${ts},
      ${ts},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE
      SET n = sync_engine_topic_seq.n + CAST(1 AS BIGINT),
          updated_at = ${ts},
          deleted_at = NULL
    RETURNING n
  `);
  const n = rows[0]?.n;
  if (n === undefined) {
    throw new Error(`allocateTopicPushSeq: no row for topic=${topic}`);
  }
  return String(n);
}

function dedupeTopics(topics: readonly Topic[]): Topic[] {
  return [...new Set(topics)].sort();
}

export async function allocateTopicPushSeqs(
  db: SqlClient,
  topics: readonly Topic[],
  now: () => number,
  onFinalQuerySent?: () => void
): Promise<ReadonlyMap<Topic, string>> {
  const unique = dedupeTopics(topics);
  const out = new Map<Topic, string>();
  if (unique.length === 0) {
    onFinalQuerySent?.();
    return out;
  }
  if (unique.length === 1) {
    const topic = present(unique[0], 'the only topic');
    const pending = allocateTopicPushSeq(db, topic, now);
    onFinalQuerySent?.();
    out.set(topic, await pending);
    return out;
  }

  const ts = managedUpdatedAtIso(now);
  const valueFrags = unique.map(
    (topic) => sql`(${topicRowId(topic)}, ${topic}, 1, ${ts}, ${ts}, ${null})`
  );
  const pending = db.query(sql<{
    topic: string;
    n: number | string | bigint;
  }>`
    INSERT INTO sync_engine_topic_seq (
      id, topic, n, created_at, updated_at, deleted_at
    )
    VALUES ${join(valueFrags)}
    ON CONFLICT (id) DO UPDATE
      SET n = sync_engine_topic_seq.n + CAST(1 AS BIGINT),
          updated_at = ${ts},
          deleted_at = NULL
    RETURNING topic, n
  `);
  onFinalQuerySent?.();
  const rows = await pending;
  for (const row of rows) {
    out.set(row.topic, String(row.n));
  }
  for (const topic of unique) {
    if (out.has(topic)) continue;
    out.set(topic, await allocateTopicPushSeq(db, topic, now));
  }
  return out;
}
