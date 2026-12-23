import { describe, expect, test } from 'bun:test';
import {
  BACKFILL_BATCH_ROWS,
  forEachBackfillRange,
  lockBudgetDrift,
  MAX_LOCKED_REWRITE_ROWS,
  rewritesRowsUnderLock,
  tablesNeedingRowBound,
} from '@pkgs/db-schema-postgres-shared-ts/lock-budget';
import { assertLockBudget } from '@pkgs/db-schema-postgres-shared-ts/locked-table-phase';
import { createRecordingSqlClient } from '@pkgs/db-schema-root-shared-ts/fake-sql-client';
import { asSchemaIdent } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type { ServerOperation } from '@pkgs/db-schema-root-shared-ts/operations';

const T = asSchemaIdent('entries');
const C = asSchemaIdent('label_copy');

const constant: ServerOperation = {
  kind: 'backfill',
  table: T,
  column: C,
  expression: { kind: 'boolean', value: false },
};
const computed: ServerOperation = {
  kind: 'backfill',
  table: T,
  column: C,
  expression: { kind: 'column', name: 'label' },
};
const widen: ServerOperation = { kind: 'widen_integer', table: T, column: C };
const add: ServerOperation = {
  kind: 'add_column',
  table: T,
  column: C,
  type: 'text',
};

describe('lock budget', () => {
  test('only computed backfills and integer widening rewrite rows under a lock', () => {
    expect([add, constant, computed, widen].map(rewritesRowsUnderLock)).toEqual(
      [false, false, true, true]
    );
    expect(tablesNeedingRowBound([add, constant])).toEqual([]);
    expect(tablesNeedingRowBound([computed, widen])).toEqual(['entries']);
  });

  test('a rewrite is admitted up to the budget and refused above it or when the size is unknown', () => {
    const at = new Map([['entries', MAX_LOCKED_REWRITE_ROWS]]);
    const over = new Map([['entries', MAX_LOCKED_REWRITE_ROWS + 1]]);
    expect(lockBudgetDrift([computed, widen], at)).toEqual([]);
    expect(lockBudgetDrift([computed, widen], over)).toHaveLength(2);
    expect(lockBudgetDrift([widen], new Map())).toHaveLength(1);
    expect(lockBudgetDrift([add, constant], new Map())).toEqual([]);
  });
});

test('a rewrite locks out writers before counting and refuses missing size evidence', async () => {
  const client = createRecordingSqlClient();
  await expect(assertLockBudget(client, [computed])).rejects.toThrow(
    'invalid row count for entries'
  );
  const statements = client.calls.map((call) => call.sql);
  expect(statements).toHaveLength(2);
  expect(statements[0]).toBe('LOCK TABLE entries IN SHARE ROW EXCLUSIVE MODE');
  expect(statements[1]).toContain('SELECT count(*)');
});

test('a full locked backfill uses ten writes, checks for overflow, and never writes row 10,001', async () => {
  const rows = Array.from({ length: MAX_LOCKED_REWRITE_ROWS }, (_, i) => ({
    id: String(i),
  }));
  const writes: string[][] = [];
  const run = () =>
    forEachBackfillRange({
      column: 'entries.label_copy',
      fetch: (cursor) =>
        new Promise((resolve) => {
          const start = cursor === null ? 0 : Number(cursor) + 1;
          resolve(rows.slice(start, start + BACKFILL_BATCH_ROWS));
        }),
      update: (first, last) =>
        new Promise<void>((resolve) => {
          writes.push([first, last]);

          resolve();
        }),
    });
  await run();
  expect(writes).toHaveLength(10);
  expect(writes[0]).toEqual(['0', '999']);
  expect(writes.at(-1)).toEqual(['9000', '9999']);
  rows.push({ id: '10000' });
  writes.length = 0;
  await expect(run()).rejects.toThrow('exceeded the locked row budget');
  expect(writes).toHaveLength(10);
  expect(writes.at(-1)).toEqual(['9000', '9999']);
});

test('a repeated page or an oversized result stops the backfill before another write', async () => {
  const writes: string[] = [];
  const run = (ids: readonly string[]) =>
    forEachBackfillRange({
      column: 'entries.label_copy',
      fetch: () =>
        new Promise((resolve) => {
          resolve(ids.map((id) => ({ id })));
        }),
      update: (first) =>
        new Promise<void>((resolve) => {
          writes.push(first);

          resolve();
        }),
    });
  await expect(run(['a', 'b'])).rejects.toThrow('failed to advance');
  expect(writes).toEqual(['a']);
  await expect(
    run(Array.from({ length: BACKFILL_BATCH_ROWS + 1 }, (_, i) => String(i)))
  ).rejects.toThrow('exceeded the locked row budget');
  expect(writes).toEqual(['a']);
  await run([]);
  expect(writes).toEqual(['a']);
});
