import { describe, expect, test } from 'bun:test';
import { assertOffsetLimitFragment } from '@platform/sql-shared/assert-offset-limit-fragment';
import { assertOrderByFragment } from '@platform/sql-shared/assert-order-by-fragment';
import { raw } from '@platform/sql-shared/sql';
import {
  MAX_BOUND_VALUES,
  sqlChunkCount,
} from '@platform/sql-shared/sql-limits';

const BOUNDARY = /semicolons forbidden \(statement boundary\)/;
const COMMENT = /comments forbidden/;
const UNBALANCED = /unbalanced parentheses/;

const asRaw = (fragment: string) => () => raw(fragment);
const asOrderBy = (fragment: string) => () =>
  assertOrderByFragment(`ORDER BY ${fragment}`);
const asOffsetLimit = (fragment: string) => () =>
  assertOffsetLimitFragment(fragment);

describe('fragments forbid statement-boundary markers', () => {
  test('a semicolon is a statement boundary in any fragment', () => {
    expect(asRaw('SELECT 1; DROP TABLE t')).toThrow(BOUNDARY);
  });

  test('line and block comment markers are forbidden in any fragment', () => {
    expect(asRaw('a -- b')).toThrow(COMMENT);
    expect(asRaw('a /* b */')).toThrow(COMMENT);
  });

  test('the same markers are forbidden in ORDER BY and OFFSET/LIMIT fragments', () => {
    expect(asOrderBy('name; DROP TABLE t')).toThrow(BOUNDARY);
    expect(asOffsetLimit('10 -- comment')).toThrow(COMMENT);
  });
});

describe('fragments require balanced parentheses', () => {
  test('an extra closing parenthesis is rejected', () => {
    expect(asOrderBy('name)')).toThrow(UNBALANCED);
  });

  test('an unclosed opening parenthesis is rejected', () => {
    expect(asOrderBy('(name')).toThrow(UNBALANCED);
  });
});

describe('batching and bound values stay within published limits', () => {
  test('a chunk size below two is rejected', () => {
    expect(() => sqlChunkCount(10, 1)).toThrow('SQL chunkSize');
  });

  test('a chunk size of two or more counts ceil(items / chunk size) chunks', () => {
    for (const [items, size] of [
      [0, 2],
      [1, 2],
      [5, 2],
      [6, 3],
      [7, 3],
    ] as const)
      expect(sqlChunkCount(items, size)).toBe(Math.ceil(items / size));
  });

  test('at least one bound value is always allowed', () => {
    expect(MAX_BOUND_VALUES).toBeGreaterThanOrEqual(1);
  });
});
