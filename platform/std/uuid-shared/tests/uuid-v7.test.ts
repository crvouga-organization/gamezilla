import { expect, test } from 'bun:test';
import { createUuidV7 } from '@platform/uuid-shared/uuid-v7';

test('UUIDv7 refuses a non-finite timestamp instead of throwing RangeError', () => {
  const entropy = '00000000-0000-1000-8000-000000000000';
  for (const nowMs of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    expect(() => createUuidV7(nowMs, entropy)).toThrow(
      'UUIDv7 timestamp must be a finite number'
    );
  }
});

// regression: uuid-v7-mixed-case
test('UUIDv7 is lower-case even when the entropy uuid is upper-case', () => {
  expect(createUuidV7(0, '00000000-0000-1000-8000-0000000A0000')).toBe(
    '00000000-0000-7000-8000-0000000a0000'
  );
});
