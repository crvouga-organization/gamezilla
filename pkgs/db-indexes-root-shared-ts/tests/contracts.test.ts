import { describe, expect, test } from 'bun:test';
import {
  assertWithinLimit,
  LIMITS,
  LimitExceededError,
} from '@pkgs/db-indexes-root-shared-ts/limits';

describe('limits', () => {
  test('LimitExceededError formats details and preserves fields', () => {
    const err = new LimitExceededError(
      'statements',
      5000,
      LIMITS.maxStatements
    );
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('LimitExceededError');
    expect(err.label).toBe('statements');
    expect(err.value).toBe(5000);
    expect(err.limit).toBe(LIMITS.maxStatements);
    expect(err.message).toContain('statements');
    expect(err.message).toContain('5000');
  });

  test('LimitExceededError rejects invalid label or negative limit', () => {
    expect(() => new LimitExceededError('', 10, 5)).toThrow();
    expect(() => new LimitExceededError('statements', 10, -1)).toThrow();
  });

  test('assertWithinLimit accepts values in range and rejects out-of-range values', () => {
    expect(() => assertWithinLimit(0, 10, 'items')).not.toThrow();
    expect(() => assertWithinLimit(10, 10, 'items')).not.toThrow();
    expect(() => assertWithinLimit(-1, 10, 'items')).toThrow(
      LimitExceededError
    );
    expect(() => assertWithinLimit(Number.NaN, 10, 'items')).toThrow(
      LimitExceededError
    );
    expect(() =>
      assertWithinLimit(Number.POSITIVE_INFINITY, 10, 'items')
    ).toThrow(LimitExceededError);
    expect(() => assertWithinLimit(11, 10, 'items')).toThrow(
      LimitExceededError
    );
  });
});
