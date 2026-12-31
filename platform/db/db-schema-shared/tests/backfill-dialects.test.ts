import { expect, test } from 'bun:test';
import {
  type BackfillExpression,
  backfillColumnReferences,
  columnBackfill,
  MAX_BACKFILL_DEPTH,
  MAX_BACKFILL_SOURCE_LENGTH,
  MAX_BACKFILL_TEXT_LENGTH,
  parseBackfillExpression,
  printBackfillExpression,
  resolveBackfill,
} from '@platform/db-schema-shared/backfill-expression';
import {
  assertPhysicalPostgres,
  assertPhysicalSqlite,
  normalizePhysicalSqlite,
} from '@platform/db-schema-shared/physical-types';

test('renames, quoted defaults and repeated dependencies survive expression rendering', () => {
  const parsed = parseBackfillExpression(
    "trim(coalesce(old_label, 'O''Brien')) || upper(suffix) || lower(old_label)"
  );
  expect(backfillColumnReferences(parsed)).toEqual([
    'old_label',
    'suffix',
    'old_label',
  ]);
  for (const dialect of ['postgres', 'sqlite'] as const)
    expect(printBackfillExpression(parsed, dialect)).toBe(
      `(trim(coalesce("old_label", 'O''Brien')) || upper("suffix") || lower("old_label"))`
    );
});

test('parenthesized groups parse cleanly and unclosed groups fail', () => {
  const grouped = parseBackfillExpression(
    "((coalesce(old_label, 'x')) || (trim(suffix)))"
  );
  expect(backfillColumnReferences(grouped)).toEqual(['old_label', 'suffix']);
  expect(printBackfillExpression(grouped, 'postgres')).toBe(
    `(coalesce("old_label", 'x') || trim("suffix"))`
  );
  expect(printBackfillExpression(grouped, 'sqlite')).toBe(
    `(coalesce("old_label", 'x') || trim("suffix"))`
  );
  expect(() => parseBackfillExpression('(old_label')).toThrow(
    'backfill expression'
  );
});

test('nullable flag backfills preserve dialect boolean and numeric literals', () => {
  for (const [value, pg, sqlite] of [
    ['true', 'TRUE', '1'],
    ['false', 'FALSE', '0'],
    ['null', 'NULL', 'NULL'],
    ['42', '42', '42'],
  ] as const) {
    const expr = parseBackfillExpression('coalesce(flag, ' + value + ')');
    expect(printBackfillExpression(expr, 'postgres')).toBe(
      'coalesce("flag", ' + pg + ')'
    );
    expect(printBackfillExpression(expr, 'sqlite')).toBe(
      'coalesce("flag", ' + sqlite + ')'
    );
  }
});

test('malformed and oversized expressions fail before planning a data change', () => {
  const literal = "'" + 'a'.repeat(MAX_BACKFILL_TEXT_LENGTH) + "'";
  expect(
    printBackfillExpression(parseBackfillExpression(literal), 'postgres')
  ).toBe(literal);
  for (const source of [
    '',
    ' ',
    'Title',
    "'open",
    "'a\nb'",
    "'a\\b'",
    "'a;b'",
    "'a--b'",
    "'a/*b'",
    "'a$b'",
    'unknown(name)',
    'trim(a,b)',
    'coalesce(a)',
    'trim(',
    'a ||',
    'a b',
    '12.5',
    '9007199254740992',
    "'" + 'a'.repeat(MAX_BACKFILL_TEXT_LENGTH + 1) + "'",
    'a'.repeat(MAX_BACKFILL_SOURCE_LENGTH + 1),
    'trim('.repeat(MAX_BACKFILL_DEPTH + 1) +
      'a' +
      ')'.repeat(MAX_BACKFILL_DEPTH + 1),
  ])
    expect(() => parseBackfillExpression(source)).toThrow(
      'backfill expression'
    );
});

test('walk limits also apply to programmatically supplied cyclic plans', () => {
  const parts: BackfillExpression[] = [];
  const cycle: BackfillExpression = { kind: 'concat', parts };
  parts.push(cycle);
  expect(() => backfillColumnReferences(cycle)).toThrow('walk limit');
  expect(() => printBackfillExpression(cycle, 'sqlite')).toThrow('walk limit');
});

test('a physical type cannot smuggle a second clause into a planned column', () => {
  for (const [value, expected] of [
    ['TEXT', 'TEXT'],
    ['integer', 'INTEGER'],
    ['real', 'REAL'],
    ['Blob', 'BLOB'],
  ] as const) {
    assertPhysicalSqlite(value, 'flags.archived');
    expect(normalizePhysicalSqlite(value)).toBe(expected);
  }
  assertPhysicalPostgres('VARCHAR', 'flags.label');
  for (const value of [
    'TEXT NOT NULL',
    'INTEGER UNIQUE',
    'TEXT DEFAULT 1',
    '',
  ]) {
    expect(() => assertPhysicalPostgres(value, 'flags.label')).toThrow(
      'flags.label'
    );
    expect(() => assertPhysicalSqlite(value, 'flags.label')).toThrow(
      'flags.label'
    );
    expect(() => normalizePhysicalSqlite(value)).toThrow('invalid sqlite');
  }
});

test('a column is filled from what it declares first, then from the column it replaces', () => {
  const old = columnBackfill('old_label');
  expect(resolveBackfill({ type: 'text' })).toBeNull();
  expect(
    resolveBackfill({ type: 'text', backfill: { from: 'old_label' } })
  ).toEqual(old);
  expect(resolveBackfill({ type: 'text', backfill: { sql: "'x'" } })).toEqual({
    kind: 'text',
    value: 'x',
  });
  expect(resolveBackfill({ type: 'text', renamedFrom: 'old_label' })).toEqual(
    old
  );
  expect(
    resolveBackfill({ type: 'integer', widenedFrom: 'old_label' })
  ).toEqual(old);
  expect(
    resolveBackfill({
      type: 'text',
      renamedFrom: 'older',
      backfill: { from: 'old_label' },
    })
  ).toEqual(old);
});
