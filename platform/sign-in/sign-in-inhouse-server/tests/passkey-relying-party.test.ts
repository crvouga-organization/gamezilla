import { expect, test } from 'bun:test';
import { passkeyLabel } from '@platform/sign-in-inhouse-server/passkey-options';
import { passkeyRelyingParty } from '@platform/sign-in-inhouse-server/passkey-relying-party';

test('passkeys belong to exactly the web host people play on', () => {
  expect(passkeyRelyingParty('Example', 'https://www.example.com/')).toEqual({
    rpId: 'www.example.com',
    rpName: 'Example',
    origin: 'https://www.example.com',
  });
  expect(passkeyRelyingParty('Example', 'http://localhost:5173')).toEqual({
    rpId: 'localhost',
    rpName: 'Example',
    origin: 'http://localhost:5173',
  });
});

test.each([
  undefined,
  'nonsense',
  'http://www.example.com',
  'https://127.0.0.1',
  'http://[::1]:5173',
])('no browser would keep a passkey for %s', (origin) => {
  expect(passkeyRelyingParty('Example', origin)).toBeUndefined();
});

test('a passkey is labelled with a short plain name', () => {
  expect(passkeyLabel('  Brave\u202e\n Otter ', 'Example')).toBe('Brave Otter');
  expect(passkeyLabel(' \u0000 ', 'Example')).toBe('Example');
  expect(passkeyLabel('🦦'.repeat(90), 'Example')).toBe('🦦'.repeat(64));
});
