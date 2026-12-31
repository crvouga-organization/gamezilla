import { describe, expect, test } from 'bun:test';
import { assertDatabaseName } from '@platform/sql-shared/assert-database-name';
import { assertOffsetLimitFragment } from '@platform/sql-shared/assert-offset-limit-fragment';
import { assertOrderByFragment } from '@platform/sql-shared/assert-order-by-fragment';
import {
  bulk,
  empty,
  ident,
  idents,
  join,
  raw,
  Sql,
  sql,
  unsafe,
} from '@platform/sql-shared/sql';

describe('sql composition and flattening', () => {
  test('rebinding preserves nested placeholders, original values and arity', () => {
    const original = sql`SELECT id FROM items WHERE id IN (${join([1, 2])})`;
    const rebound = Sql.rebind(original, [3, 4]);
    expect(rebound.text).toBe(original.text);
    expect(rebound.sql).toBe(original.sql);
    expect(rebound.values).toEqual([3, 4]);
    expect(original.values).toEqual([1, 2]);
    expect(() => Sql.rebind(original, [3])).toThrow('preserve SQL arity');
  });

  test('formats placeholders for sqlite, named and postgres dialects and inspects cleanly', () => {
    const where = sql`status = ${'open'} AND score >= ${10}`;
    const query = sql`SELECT ${idents(['u.id', 'u.name'])} FROM ${ident('users')} u WHERE ${where}`;
    expect(query.sql).toBe(
      'SELECT u.id, u.name FROM users u WHERE status = ? AND score >= ?'
    );
    expect(query.statement).toBe(
      'SELECT u.id, u.name FROM users u WHERE status = :1 AND score >= :2'
    );
    expect(query.text).toBe(
      'SELECT u.id, u.name FROM users u WHERE status = $1 AND score >= $2'
    );
    expect(query.values).toEqual(['open', 10]);
    const inspected = query.inspect();
    expect(inspected.text).toBe(query.text);
    expect(Bun.inspect(query)).toContain('SELECT u.id, u.name FROM users u');
  });

  test('join, bulk, raw, unsafe, empty and Sql.retype preserve bindings', () => {
    const list = join([1, 2, 3], ', ', '(', ')');
    const q1 = sql`SELECT * FROM items WHERE id IN ${list}`;
    expect(q1.text).toBe('SELECT * FROM items WHERE id IN ($1, $2, $3)');
    expect(q1.values).toEqual([1, 2, 3]);

    const rows = bulk([
      ['a', 1],
      ['b', 2],
    ]);
    const q2 = sql`INSERT INTO items VALUES ${rows}`;
    expect(q2.text).toBe('INSERT INTO items VALUES ($1,$2),($3,$4)');
    expect(q2.values).toEqual(['a', 1, 'b', 2]);

    const q3 = sql`SELECT 1${empty}${raw(' AS one')}`;
    expect(q3.text).toBe('SELECT 1 AS one');

    const u = unsafe<{ id: number }>('SELECT 1; -- allowed in unsafe');
    expect(u.text).toBe('SELECT 1; -- allowed in unsafe');

    const retyped = Sql.retype<{ count: number }>(q1);
    expect(retyped.text).toBe(q1.text);
    expect(retyped.values).toEqual(q1.values);
  });

  test('rejects unsafe glue, invalid shapes and bad identifiers', () => {
    expect(() => join([])).toThrow('non-empty');
    expect(() => join([1, 2], '; ')).toThrow('semicolons');
    expect(() => raw('SELECT 1 -- comment')).toThrow('line comments');
    expect(() => raw('SELECT /* block */ 1')).toThrow('block comments');
    expect(() => bulk([])).toThrow('non-empty');
    expect(() => bulk([[]])).toThrow('multiple elements');
    expect(() => bulk([[1], [1, 2]])).toThrow('column count mismatch');
    expect(() => ident('a.b.c')).toThrow('identifier');
    expect(() => idents([])).toThrow('idents()');
    expect(() => sql(['a', 'b'])).toThrow('expected 2 strings');
  });
});

test('pagination accepts only complete parameterized clauses', () => {
  for (const clause of ['  ', 'limit ?', ' Offset ? ', 'LIMIT ? offset ?']) {
    assertOffsetLimitFragment(clause);
  }
  for (const clause of [
    'LIMIT ? extra',
    'extra OFFSET ?',
    'LIMIT ? LIMIT ?',
    'OFFSET ? OFFSET ?',
    'LIMIT ? OFFSET',
    'LIMIT ? OFFSET ? extra',
  ]) {
    expect(() => assertOffsetLimitFragment(clause)).toThrow('LIMIT/OFFSET');
  }
});

test('validates database names, LIMIT/OFFSET, and ORDER BY fragments', () => {
  assertDatabaseName('app_db_dev_1');
  expect(() => assertDatabaseName('bad-db!')).toThrow('Database name');
  assertOffsetLimitFragment('');
  assertOffsetLimitFragment('LIMIT ? OFFSET ?');
  assertOffsetLimitFragment('OFFSET ?');
  expect(() => assertOffsetLimitFragment('LIMIT 10; DROP TABLE x')).toThrow(
    'LIMIT/OFFSET'
  );
  assertOrderByFragment('');
  assertOrderByFragment('ORDER BY COALESCE(score, 0) DESC, id ASC');
  expect(() => assertOrderByFragment('ORDER BY id; DROP TABLE x')).toThrow(
    'semicolons'
  );
  expect(() => assertOrderByFragment('ORDER BY (id')).toThrow('parentheses');
  expect(() => assertOrderByFragment('ORDER BY id)')).toThrow('parentheses');
});
