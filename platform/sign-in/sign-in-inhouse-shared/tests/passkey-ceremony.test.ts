import { expect, test } from 'bun:test';
import {
  isPasskeyPurpose,
  PASSKEY_PURPOSES,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';

test('a passkey is asked for only for a known purpose', () => {
  expect(PASSKEY_PURPOSES.every(isPasskeyPurpose)).toBe(true);
  expect(['', 'Create', 'delete', 'sign-in '].some(isPasskeyPurpose)).toBe(
    false
  );
});
