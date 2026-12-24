import { expect, test } from 'bun:test';
import { fingerprint } from '@platform/test-runtime-shared/fingerprint';

// regression: fingerprint-rejects-null-field
test('a value with a null field has a fingerprint that ignores key order', () => {
  expect(fingerprint({ b: null, a: { d: [null], c: 1 } })).toBe(
    '{"a":{"c":1,"d":[null]},"b":null}'
  );
  expect(fingerprint({ a: { c: 1, d: [null] }, b: null })).toBe(
    fingerprint({ b: null, a: { d: [null], c: 1 } })
  );
});

test('special object keys survive canonicalization without changing the prototype', () => {
  const input: unknown = JSON.parse('{"__proto__":{"x":1},"key":true}');
  expect(fingerprint(input)).toBe('{"__proto__":{"x":1},"key":true}');
});
