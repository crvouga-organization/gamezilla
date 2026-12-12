import { expect, test } from 'bun:test';
import { analyzeSqlStatements } from './sql-analyze';
import type { SqlCatalog, SqlTable } from './sql-catalog';

function table(
  columns: readonly string[],
  unique: readonly (readonly string[])[] = []
): SqlTable {
  return {
    columns: new Map(['id', ...columns].map((name) => [name, 'text'])),
    retired: new Map(),
    uniqueKeys: [['id'], ...unique],
    indexes: [],
  };
}

const CATALOG: SqlCatalog = {
  fingerprint: 'fixture',
  tables: new Map([
    ['accounts', table(['provider', 'external', 'user_id'])],
    ['users', table(['name', 'host'])],
    ['seats', table(['owner', 'game'], [['owner']])],
    ['links', table(['low', 'high'], [['low', 'high']])],
  ]),
};

function rules(sql: string): string[] {
  const path = 'libs/example-shared-ts/src/query.ts';
  return analyzeSqlStatements(
    [{ path, line: 1, sql, engine: false }],
    CATALOG
  ).map((found) => found.rule);
}

const UNSTABLE = ['sql-unordered-limit'];

test('LIMIT 1 is only stable when a unique key pins the row', () => {
  expect(rules('SELECT id FROM accounts LIMIT 1')).toEqual(UNSTABLE);
  expect(rules('SELECT id FROM accounts WHERE id = ? LIMIT 1')).toEqual([]);
  expect(rules('SELECT owner FROM seats WHERE game = ? LIMIT 1')).toEqual(
    UNSTABLE
  );
});

test('a unique key reaches joined rows through equalities', () => {
  const joined = 'SELECT u.name FROM seats s JOIN users u';
  expect(rules(`${joined} ON u.id = s.game WHERE s.owner = ? LIMIT 1`)).toEqual(
    []
  );
  expect(
    rules(`${joined} ON u.id = COALESCE(s.game, s.id) WHERE s.id = ? LIMIT 1`)
  ).toEqual([]);
  expect(rules(`${joined} ON u.host = s.id WHERE s.id = ? LIMIT 1`)).toEqual(
    UNSTABLE
  );
});

test('identical constant rows are stable, different ones are not', () => {
  const found = (first: string, second: string) =>
    rules(
      `SELECT ${first} AS hit FROM users UNION ALL SELECT ${second} AS hit FROM users LIMIT 1`
    );
  expect(found('1', '1')).toEqual([]);
  expect(found('1', '2')).toEqual(UNSTABLE);
  expect(found('name', 'name')).toEqual(UNSTABLE);
});

test('DISTINCT ordered by every output column is stable', () => {
  const picked = 'SELECT DISTINCT provider, external FROM accounts';
  expect(rules(`${picked} ORDER BY provider, external LIMIT ?`)).toEqual([]);
  expect(rules(`${picked} ORDER BY provider LIMIT ?`)).toEqual(UNSTABLE);
});

test('UNION is redundant only when both branches read the same columns', () => {
  const branch = (column: string, where: string) =>
    `SELECT ${column} AS id FROM links WHERE ${where} = ?`;
  expect(
    rules(`${branch('low', 'high')} UNION ${branch('high', 'low')}`)
  ).toEqual([]);
  expect(rules(`${branch('id', 'high')} UNION ${branch('id', 'low')}`)).toEqual(
    ['sql-union-or']
  );
});
