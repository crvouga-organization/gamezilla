import { expect, test } from 'bun:test';
import type { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { AssertCrashError } from '@pkgs/assert-root-shared-ts/assert-crash-error';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';

function failsWithCrash(run: () => void): boolean {
  try {
    run();
    return false;
  } catch (error) {
    return error instanceof AssertCrashError;
  }
}

function linearContains(items: readonly unknown[], probe: unknown): boolean {
  for (const item of items) {
    if (item === probe || (Number.isNaN(item) && Number.isNaN(probe))) {
      return true;
    }
  }
  return false;
}

test('assert.contains agrees with independent reference model across arrays and sets', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-contains-reference-model',
    fc.property(
      fc.array(fc.oneof(fc.string(), fc.integer()), { maxLength: 20 }),
      fc.oneof(fc.string(), fc.integer(), fc.constant(null)),
      (items, probe) => {
        const expected = linearContains(items, probe);
        expect(
          !failsWithCrash(() => a.contains(items, probe, 'array membership'))
        ).toBe(expected);
        const set = new Set(items);
        expect(
          !failsWithCrash(() => a.contains(set, probe, 'set membership'))
        ).toBe(expected);
      }
    )
  );
});

test('assert.hasKey agrees with independent entry-list reference model', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-has-key-reference-model',
    fc.property(
      fc.array(fc.tuple(fc.string({ maxLength: 8 }), fc.integer()), {
        maxLength: 16,
      }),
      fc.string({ maxLength: 8 }),
      (entries, probe) => {
        const map = new Map(entries);
        const expected = entries.some(([key]) => key === probe);
        expect(!failsWithCrash(() => a.hasKey(map, probe, 'map key'))).toBe(
          expected
        );
      }
    )
  );
});

test('equals and notEquals satisfy strict duality on finite primitives', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-equals-not-equals-duality',
    fc.property(
      fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)),
      fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)),
      (left, right) => {
        const eqPass = !failsWithCrash(() => a.equals(left, right, 'eq'));
        const neqPass = !failsWithCrash(() => a.notEquals(left, right, 'neq'));
        expect(eqPass).toBe(!neqPass);
      }
    )
  );
});

test('numeric assertions agree with IEEE-754 finite and safe-integer specifications', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-numeric-specifications',
    fc.property(
      fc.oneof(
        fc.double(),
        fc.integer(),
        fc.constant(Number.NaN),
        fc.constant(Number.POSITIVE_INFINITY),
        fc.constant(Number.NEGATIVE_INFINITY)
      ),
      (n) => {
        const isPos = !failsWithCrash(() => a.positive(n, 'pos'));
        const isNonNeg = !failsWithCrash(() => a.nonNegative(n, 'nonneg'));
        const isPosInt = !failsWithCrash(() => a.positiveInteger(n, 'posInt'));
        const isNonNegInt = !failsWithCrash(() =>
          a.nonNegativeInteger(n, 'nnInt')
        );
        expect(!failsWithCrash(() => a.number(n, 'finite'))).toBe(
          Number.isFinite(n)
        );
        expect(!failsWithCrash(() => a.integer(n, 'int'))).toBe(
          Number.isSafeInteger(n)
        );
        expect(isPos).toBe(Number.isFinite(n) && n > 0);
        expect(isPosInt).toBe(Number.isSafeInteger(n) && n > 0);
        expect(isNonNegInt).toBe(Number.isSafeInteger(n) && n >= 0);
        if (isPos) expect(isNonNeg).toBe(true);
        if (isPosInt) expect(isNonNegInt).toBe(true);
      }
    )
  );
});

test('inRange satisfies closed interval and widening monotonicity laws', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-in-range-laws',
    fc.property(
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: -100, max: 100 }),
      (value, min, max) => {
        const inBounds = min <= max && value >= min && value <= max;
        expect(!failsWithCrash(() => a.inRange(value, min, max, 'range'))).toBe(
          inBounds
        );
        if (inBounds) {
          expect(
            !failsWithCrash(() => a.inRange(value, min - 1, max + 1, 'widened'))
          ).toBe(true);
        }
      }
    )
  );
});

test('boundedLength agrees with non-negative cap bounds', () => {
  const a: Assert = assert;
  assertProperty(
    'assert-bounded-length-laws',
    fc.property(
      fc.array(fc.integer(), { maxLength: 25 }),
      fc.integer({ min: -2, max: 30 }),
      (arr, cap) => {
        const lenOk = cap >= 0 && arr.length <= cap;
        expect(
          !failsWithCrash(() => a.boundedLength(arr, cap, 'bounded'))
        ).toBe(lenOk);
      }
    )
  );
});
