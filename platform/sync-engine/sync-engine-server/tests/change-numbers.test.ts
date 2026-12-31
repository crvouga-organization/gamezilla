import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { MAX_BOUND_VALUES } from '@platform/sql-shared/sql-limits';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const NOW = 1_000;
const MANY = 7_000;

async function openDatabase(): Promise<{
  readonly db: SqlClient;
  readonly valuesSent: number[];
}> {
  const inner = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, inner).reconcile();
  const valuesSent: number[] = [];
  return {
    valuesSent,
    db: {
      connect: () => inner.connect(),
      disconnect: () => inner.disconnect(),
      query: (statement) => {
        valuesSent.push(statement.values.length);
        return inner.query(statement);
      },
      run: (statement) => inner.run(statement),
      prepare: (statement) => inner.prepare(statement),
      transaction: (work) => inner.transaction(work),
    },
  };
}

// regression: a-change-for-thousands-of-people-could-not-be-saved
test('a change that thousands of people hear about is numbered for every one of them', async () => {
  const { db, valuesSent } = await openDatabase();
  const people = Array.from({ length: MANY }, (_, index) => `user:${index}`);
  let sentBeforeTheLast = -1;
  const first = await allocateTopicPushSeqs(
    db,
    changesTo(people, ['spaces']),
    () => NOW,
    () => {
      sentBeforeTheLast = valuesSent.length;
    }
  );
  expect(first.size).toBe(MANY);
  expect(new Set(first.values())).toEqual(new Set(['1']));
  expect(sentBeforeTheLast).toBe(valuesSent.length);
  expect(Math.max(...valuesSent)).toBeLessThanOrEqual(MAX_BOUND_VALUES);
  const second = await allocateTopicPushSeqs(
    db,
    changesTo(people, ['spaces']),
    () => NOW
  );
  expect(new Set(second.values())).toEqual(new Set(['2']));
});

test('a change nobody hears about needs no number', async () => {
  const { db, valuesSent } = await openDatabase();
  let finished = 0;
  const numbers = await allocateTopicPushSeqs(
    db,
    new Map(),
    () => NOW,
    () => {
      finished += 1;
    }
  );
  expect(numbers.size).toBe(0);
  expect(finished).toBe(1);
  expect(valuesSent).toEqual([]);
});
