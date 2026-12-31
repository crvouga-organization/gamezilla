import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  normalizeRecoveryCode,
  recoveryCodeFrom,
} from '@platform/sign-in-inhouse-shared/recovery-code';
import fc from 'fast-check';

test('every code survives being copied out by hand', async () => {
  await assertProperty(
    'copied recovery codes',
    fc.property(
      fc.uniqueArray(fc.uuid(), { minLength: 2, maxLength: 2 }),
      (entropy) => {
        const code = recoveryCodeFrom(entropy);
        expect(code).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
        const plain = code.replaceAll('-', '');
        const scribbled = ` ${code.toLowerCase().replaceAll('0', 'o').replaceAll('1', 'l').replaceAll('-', '  ')} `;
        expect(normalizeRecoveryCode(code)).toBe(plain);
        expect(normalizeRecoveryCode(scribbled)).toBe(plain);
      }
    )
  );
});

test('anything else is no code', () => {
  for (const raw of [
    '',
    'ABCDE',
    'U'.repeat(25),
    '0'.repeat(26),
    'é'.repeat(25),
  ])
    expect(normalizeRecoveryCode(raw)).toBeNull();
});

test('a code needs two unguessable values', () => {
  expect(() => recoveryCodeFrom(['one'])).toThrow();
  expect(() => recoveryCodeFrom(['one', 'one'])).toThrow();
});
