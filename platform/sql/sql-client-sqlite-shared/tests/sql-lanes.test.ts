import { describe, expect, test } from 'bun:test';
import type { SqlLane } from '../src/sql-lanes';
import { createLaneQueue, laneOfSql } from '../src/sql-lanes';

function openQueue() {
  const enqueue = createLaneQueue();
  const order: string[] = [];
  const add = (name: string, lane?: SqlLane): Promise<void> =>
    enqueue(async () => {
      order.push(name);
    }, lane);
  return { enqueue, order, add };
}

describe('the lane of a statement', () => {
  test.each([
    ['SELECT 1', 'read'],
    ['  select id from moves', 'read'],
    ['WITH a AS (SELECT 1) SELECT * FROM a', 'read'],
    ['WITH a AS (SELECT 1) INSERT INTO moves SELECT * FROM a', undefined],
    ['INSERT INTO moves VALUES (1)', undefined],
    ['INSERT INTO sync_engine_scope_meta VALUES (1)', 'bookkeeping'],
    ['INSERT OR REPLACE INTO "sync_engine_push_applied" ()', 'bookkeeping'],
    ['DELETE FROM sync_engine_staged_blobs', 'bookkeeping'],
    ['UPDATE sync_engine_mutations SET id = 1', undefined],
  ] as const)('%s', (text, lane) => {
    expect(laneOfSql(text)).toBe(lane);
  });
});

describe('the queue of one connection', () => {
  test('runs one job after the other, also after a failure', async () => {
    const { enqueue, order, add } = openQueue();
    const failing = enqueue(async () => {
      order.push('fails');
      throw new Error('full');
    });
    const next = add('next');
    await expect(failing).rejects.toThrow('full');
    await next;
    expect(order).toEqual(['fails', 'next']);
  });

  test('lets a transaction pass reads and bookkeeping, not saves', async () => {
    const { order, add } = openQueue();
    await Promise.all([
      add('save'),
      add('read', 'read'),
      add('bookkeeping', 'bookkeeping'),
      add('transaction', 'transaction'),
    ]);
    expect(order).toEqual(['save', 'transaction', 'read', 'bookkeeping']);
  });

  test('lets what a person does pass other transactions', async () => {
    const { order, add } = openQueue();
    await Promise.all([
      add('background', 'transaction'),
      add('first', 'foreground-transaction'),
      add('second', 'foreground-transaction'),
    ]);
    expect(order).toEqual(['first', 'second', 'background']);
  });

  test('lets nobody wait for more than four who came later', async () => {
    const { order, add } = openQueue();
    await Promise.all([
      add('read', 'read'),
      ...['1', '2', '3', '4', '5'].map((name) => add(name, 'transaction')),
    ]);
    expect(order).toEqual(['1', '2', '3', '4', 'read', '5']);
  });
});
