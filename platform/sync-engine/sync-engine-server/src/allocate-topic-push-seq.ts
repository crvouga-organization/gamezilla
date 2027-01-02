import { AsyncLocalStorage } from 'node:async_hooks';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { skipAllNullRows } from '@platform/sql-client-shared/statement-cache';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql, { join } from '@platform/sql-shared/sql';

import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import {
  ownerChangeIds,
  type TopicChanges,
  topicRowId,
} from '@platform/sync-engine-shared/owner-changes';

type Raise = { readonly topic: Topic; number: bigint | null };
type Numbers = ReadonlyMap<string, string>;

export class UntoldNumbers {
  private raises: readonly Raise[] = [];

  during<T>(work: () => Promise<T>): Promise<T> {
    return untold.run(this, work);
  }

  raising(topics: Iterable<Topic>) {
    const started = Array.from(topics, (topic): Raise => {
      return { topic, number: null };
    });
    assert.ok(started.length > 0, 'a save raises the number of some topic');
    this.raises = [...this.raises, ...started];
    return {
      answered: (numbers: Numbers): void => {
        for (const raise of started)
          raise.number = BigInt(numberIn(numbers, raise.topic));
      },
      rolledBack: (): void => {
        this.raises = this.raises.filter((raise) => !started.includes(raise));
      },
    };
  }

  told(numbers: Numbers): void {
    assert.ok(
      this.raises.every(({ number }) => number === null || number > 0n),
      'a raised number counts from one'
    );
    this.raises = this.raises.filter(({ topic, number }) => {
      const told = numbers.get(topic);
      return told === undefined || number === null || number > BigInt(told);
    });
  }

  topics(): readonly Topic[] {
    return [...new Set(this.raises.map(({ topic }) => topic))];
  }

  storedAmong(positions: Readonly<Record<Topic, string>>): Map<Topic, string> {
    const stored = this.raises.flatMap(({ topic, number }) => {
      const position = positions[topic];
      return position === undefined ||
        position === '0' ||
        BigInt(position) < (number ?? 0n)
        ? []
        : [[topic, position] as const];
    });
    return new Map(stored);
  }
}

const untold = new AsyncLocalStorage<UntoldNumbers>();

export function numbersTold(numbers: ReadonlyMap<Topic, string>): void {
  untold.getStore()?.told(numbers);
}

function numberIn(numbers: Numbers, topic: Topic): string {
  return present(numbers.get(topic), `the change number of ${topic}`);
}

function numberedIds(changes: TopicChanges): string[] {
  const ids = new Set<string>();
  for (const [topic, tables] of changes) {
    ids.add(topicRowId(topic));
    for (const id of ownerChangeIds(topic, tables)) ids.add(id);
  }
  return [...ids].sort();
}

const IDS_PER_STATEMENT = 5_000;

type RaisedRow = {
  readonly topic: string | null;
  readonly n: number | string | bigint | null;
};

function isPostgresDb(db: Pick<SqlClient, 'query'>): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

function raiseNumbers(
  db: Pick<SqlClient, 'query'>,
  ids: readonly string[],
  ts: string,
  hasSubkeys: boolean
): Promise<readonly RaisedRow[]> {
  if (hasSubkeys && isPostgresDb(db)) {
    return db.query(
      skipAllNullRows(sql<RaisedRow>`
        INSERT INTO sync_engine_topic_seq (
          id, topic, n, created_at, updated_at, deleted_at
        )
        VALUES ${join(ids.map((id) => sql`(${id}, ${id}, 1, ${ts}, ${ts}, ${null})`))}
        ON CONFLICT (id) DO UPDATE
          SET n = sync_engine_topic_seq.n + CAST(1 AS BIGINT),
              updated_at = ${ts},
              deleted_at = NULL
        RETURNING
          CASE WHEN position('#' in topic) = 0 THEN topic END AS topic,
          CASE WHEN position('#' in topic) = 0 THEN n END AS n
      `)
    );
  }
  return db.query(sql<RaisedRow>`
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
  const hasSubkeys = ids.length > changes.size;
  const parts = Map.groupBy(ids, (_id, at) =>
    Math.floor(at / IDS_PER_STATEMENT)
  );
  const raising = untold.getStore()?.raising(changes.keys());
  const pending = [...parts.values()].map((part) =>
    raiseNumbers(db, part, ts, hasSubkeys)
  );
  onFinalQuerySent?.();
  try {
    const raised = (await Promise.all(pending)).flat();
    const numbers = new Map(
      raised.flatMap((row) =>
        row.topic === null || row.n === null
          ? []
          : [[row.topic, String(row.n)] as const]
      )
    );
    raising?.answered(numbers);
    return new Map(
      [...changes.keys()]
        .sort()
        .map((topic) => [topic, numberIn(numbers, topic)])
    );
  } catch (error: unknown) {
    if (isTransientConflict(error)) raising?.rolledBack();
    throw error;
  }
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
