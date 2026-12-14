import { expect, test } from 'bun:test';
import { createAuthSessionOpener } from '../src/wall-capacitor-navigation';

const callbackUrl = 'https://www.example.test/sso-callback';
const policy = {
  callbackUrl,
  route: (url: string) =>
    url.startsWith('https://www.example.test/') ? new URL(url).pathname : null,
};
const launch =
  'https://api.example.test/api/auth/oauth/launch?callbackUrl=' +
  encodeURIComponent(callbackUrl);

test('native sign-in delivers the one-time response to the waiting client', async () => {
  const result = { type: 'success', url: callbackUrl + '?code=once' } as const;
  const open = createAuthSessionOpener(
    policy,
    { pending: undefined },
    {
      open: async ({ url }) => {
        expect(url).toBe(launch);
        return result;
      },
    }
  );
  expect(await open(launch, callbackUrl)).toEqual(result);
});

test('a native cancellation or concurrent sign-in never launches a second browser', async () => {
  for (const type of ['cancel', 'locked'] as const) {
    const open = createAuthSessionOpener(
      policy,
      { pending: undefined },
      { open: async () => ({ type }) }
    );
    expect(await open(launch, callbackUrl)).toEqual({ type });
  }
});

test('sign-in rejects an unexpected destination or callback', async () => {
  for (const url of [
    'https://other.test/sso-callback',
    'https://www.example.test/chess/puzzle/1',
    '',
  ]) {
    const open = createAuthSessionOpener(
      policy,
      { pending: undefined },
      { open: async () => ({ type: 'success', url }) }
    );
    expect(() => open(launch + 'x', callbackUrl)).toThrow('destination');
    await expect(open(launch, callbackUrl)).rejects.toThrow('response');
  }
});
