import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';

import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import {
  ownerChangeIds,
  type TopicChanges,
  topicRowId,
} from '@platform/sync-engine-shared/owner-changes';

function numberedIds(changes: TopicChanges): string[] {
  const ids = new Set<string>();
  for (const [topic, tables] of changes) {
    ids.add(topicRowId(topic));
    for (const id of ownerChangeIds(topic, tables)) ids.add(id);
  }
  return [...ids].sort();
}

const IDS_PER_STATEMENT = 5_000;

function raiseNumbers(
  db: Pick<SqlClient, 'query'>,
  ids: readonly string[],
  ts: string
): Promise<readonly { topic: string; n: number | string | bigint }[]> {
  return db.query(sql<{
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
}

export async function allocateTopicPushSeqs(
  db: Pick<SqlClient, 'query'>,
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
  const parts = Map.groupBy(ids, (_id, at) =>
    Math.floor(at / IDS_PER_STATEMENT)
  );
  const pending = [...parts.values()].map((part) => raiseNumbers(db, part, ts));
  onFinalQuerySent?.();
  const numbers = new Map(
    (await Promise.all(pending)).flat().map((row) => [row.topic, String(row.n)])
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

export async function raiseEveryNumber(
  tx: Pick<SqlClient, 'run'>,
  now: () => number
): Promise<void> {
  await tx.run(sql`
    UPDATE sync_engine_topic_seq
    SET n = n + CAST(1 AS BIGINT), updated_at = ${managedUpdatedAtIso(now)}
  `);
}
