import { expect, test } from 'bun:test';
import { plainDeepEqual } from '../src/plain-deep-equal';

test('plainDeepEqual treats undefined-valued keys as absent', () => {
  expect(plainDeepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  expect(plainDeepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
  expect(plainDeepEqual({ a: 1, b: undefined }, { a: 1, b: undefined })).toBe(
    true
  );
  expect(
    plainDeepEqual({ outer: { a: 1, b: undefined } }, { outer: { a: 1 } })
  ).toBe(true);
});

test('plainDeepEqual still distinguishes undefined from a defined value', () => {
  expect(plainDeepEqual({ a: 1, b: undefined }, { a: 1, b: 2 })).toBe(false);
  expect(plainDeepEqual({ a: 1, b: 2 }, { a: 1, b: undefined })).toBe(false);
  expect(plainDeepEqual({ a: 1, b: null }, { a: 1 })).toBe(false);
  expect(plainDeepEqual({ a: 1 }, { a: 1, b: null })).toBe(false);
  expect(plainDeepEqual([undefined], [])).toBe(false);
  expect(plainDeepEqual([undefined], [null])).toBe(false);
});
