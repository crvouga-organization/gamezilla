import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { topicRowId } from '@platform/sync-engine-shared/owner-changes';

const TOPICS_PER_STATEMENT = 1_000;

export type ChangeNumbers = ReadonlyMap<string, string>;

export async function readChangeNumbers(
  db: Pick<SqlClient, 'query'>,
  ids: readonly string[]
): Promise<ChangeNumbers> {
  if (ids.length === 0) return new Map();
  const rows = await db.query(sql<{
    readonly id: string;
    readonly n: number | string | bigint;
  }>`
    SELECT id, n FROM sync_engine_topic_seq
    WHERE id IN (${join(ids.map((id) => sql`${id}`))}) AND deleted_at IS NULL
  `);
  return new Map(rows.map((row) => [row.id, String(row.n)]));
}

export async function readTopicPositions(
  db: Pick<SqlClient, 'query'>,
  topics: readonly Topic[]
): Promise<Readonly<Record<Topic, string>>> {
  const asked = [...new Set(topics)].sort();
  const parts = Map.groupBy(asked, (_topic, at) =>
    Math.floor(at / TOPICS_PER_STATEMENT)
  );
  const positions = await Promise.all(
    [...parts.values()].map(async (part) => {
      const numbers = await readChangeNumbers(db, part.map(topicRowId));
      return part.map(
        (topic) => [topic, numbers.get(topicRowId(topic)) ?? '0'] as const
      );
    })
  );
  return Object.fromEntries(positions.flat());
}

export async function readRaisedNumbers(
  db: Pick<SqlClient, 'query'>,
  topics: readonly Topic[]
): Promise<ReadonlyMap<Topic, string>> {
  const numbers = await readChangeNumbers(db, topics.map(topicRowId));
  return new Map(
    topics.map((topic) => [
      topic,
      present(
        numbers.get(topicRowId(topic)),
        `the number a change to ${topic} raised in its own transaction`
      ),
    ])
  );
}
