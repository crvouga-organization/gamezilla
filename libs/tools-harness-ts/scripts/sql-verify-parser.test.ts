import { expect, test } from 'bun:test';
import { analyzeSqlStatements } from './sql-analyze';
import type { SqlCatalog } from './sql-catalog';

const CATALOG: SqlCatalog = {
  fingerprint: 'fixture',
  tables: new Map([
    [
      'events',
      {
        columns: new Map([
          ['id', 'text'],
          ['at', 'timestamp'],
        ]),
        retired: new Map(),
        uniqueKeys: [['id']],
        indexes: [],
      },
    ],
  ]),
};

function rules(sql: string, engine = false): string[] {
  const path = 'libs/example-shared-ts/src/query.ts';
  return analyzeSqlStatements([{ path, line: 1, sql, engine }], CATALOG).map(
    (found) => found.rule
  );
}

test('portable words the parser reserves still parse', () => {
  expect(rules('SELECT at FROM events')).toEqual([]);
  expect(rules('SELECT id AS locked FROM events')).toEqual([]);
  expect(
    rules('INSERT INTO events AS e (id) VALUES (?) ON CONFLICT (id) DO NOTHING')
  ).toEqual([]);
  expect(rules('SELECT FROM WHERE')).toEqual(['sql-parse']);
});

test('CROSS JOIN is recognized when the first table has no alias', () => {
  const picked = 'WITH one AS (SELECT 1 AS n) SELECT events.id, one.n';
  expect(rules(`${picked} FROM events CROSS JOIN one`)).toEqual([]);
  expect(rules(`${picked} FROM events INNER JOIN one`)).toContain(
    'sql-missing-join'
  );
});

test('row locks and casts parse, and stay dialect errors in portable SQL', () => {
  const locked = 'SELECT id FROM events FOR UPDATE SKIP LOCKED';
  expect(rules(locked, true)).toEqual([]);
  expect(rules(locked)).toContain('sql-engine-dialect');
  expect(rules('SELECT coalesce(?::bigint, 0) AS n', true)).toEqual([]);
  expect(rules('SELECT coalesce(?::bigint, 0) AS n')).toEqual(['sql-parse']);
});
