import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  bigintToJsonSafe,
  normalizePgRows,
  normalizePgValue,
} from '@platform/sql-client-postgres-shared/normalize-pg-int8';

describe('bigintToJsonSafe', () => {
  test('safe int8 becomes number via decimal text (engine-safe)', () => {
    expect(bigintToJsonSafe(42n)).toBe(42);
    expect(typeof bigintToJsonSafe(42n)).toBe('number');
    expect(bigintToJsonSafe(-7n)).toBe(-7);
  });

  test('unsafe int8 becomes decimal string', () => {
    const huge = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
    expect(bigintToJsonSafe(huge)).toBe(huge.toString());
  });
});

describe('normalizePgValue', () => {
  test('safe int8 bigint becomes number', () => {
    expect(normalizePgValue(42n)).toBe(42);
    expect(typeof normalizePgValue(42n)).toBe('number');
  });

  test('unsafe int8 bigint becomes decimal string', () => {
    const huge = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
    expect(normalizePgValue(huge)).toBe(huge.toString());
  });

  test('non-bigint values pass through', () => {
    expect(normalizePgValue(7)).toBe(7);
    expect(normalizePgValue('x')).toBe('x');
    expect(normalizePgValue(null)).toBe(null);
  });

  test('nested arrays and plain objects are walked', () => {
    expect(normalizePgValue({ n: 5n, kids: [1n, { k: 2n }] })).toEqual({
      n: 5,
      kids: [1, { k: 2 }],
    });
  });

  // regression: times-from-the-database-lost-their-milliseconds
  test('a time becomes its text, with every millisecond', () => {
    const when = '2020-01-01T00:00:00.123Z';
    expect(normalizePgValue(new Date(when))).toBe(when);
    expect(normalizePgValue([new Date(when)])).toEqual([when]);
    const never = new Date(Number.NaN);
    expect(normalizePgValue(never)).toBe(never);
  });

  test('bytes pass through', () => {
    const bytes = new Uint8Array([1, 2]);
    expect(normalizePgValue(bytes)).toBe(bytes);
  });
});

describe('normalizePgRows', () => {
  test('preserves special column names, JSON keys and numeric text', () => {
    const rows = normalizePgRows([
      { ['__proto__']: 42n, doc: { ['__proto__']: { id: 1n }, text: '42' } },
    ]);
    expect(JSON.stringify(rows)).toBe(
      '[{"__proto__":42,"doc":{"__proto__":{"id":1},"text":"42"}}]'
    );
    expect(Object.getPrototypeOf(present(rows[0], 'row').doc)).toBe(
      Object.prototype
    );
  });

  test('coerces row fields so JSON.stringify and Math.max work', () => {
    const rows = normalizePgRows<Record<string, unknown>>([
      { n: 5n, label: 'ok' },
    ]);
    expect(rows[0]?.['n']).toBe(5);
    expect(() => JSON.stringify(rows)).not.toThrow();
    expect(Math.max(0, Number(present(rows[0], 'rows[0]')['n']))).toBe(5);
  });
});
