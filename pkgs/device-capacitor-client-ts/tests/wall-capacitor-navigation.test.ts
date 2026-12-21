import { expect, test } from 'bun:test';
import type { OpenAuthSessionResult } from '@pkgs/auth-root-shared-ts/open-auth-session';
import {
  createAuthNavigationHandlers,
  createAuthSessionOpener,
  createShareLink,
} from '../src/wall-capacitor-navigation';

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
      open: ({ url }) =>
        new Promise((resolve) => {
          expect(url).toBe(launch);
          resolve(result);
        }),
    }
  );
  expect(await open(launch, callbackUrl)).toEqual(result);
});

test('a native cancellation or concurrent sign-in never launches a second browser', async () => {
  for (const type of ['cancel', 'locked'] as const) {
    const open = createAuthSessionOpener(
      policy,
      { pending: undefined },
      { open: () => Promise.resolve({ type }) }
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
      { open: () => Promise.resolve({ type: 'success', url }) }
    );
    expect(() => open(launch + 'x', callbackUrl)).toThrow('destination');
    await expect(open(launch, callbackUrl)).rejects.toThrow('response');
  }
});

test('browserFinished arriving just before appUrlOpen waits for grace window so OAuth callback succeeds', async () => {
  const state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
    received?: boolean;
  } = { pending: undefined, received: false };
  let closedBrowser = false;
  let scheduled: (() => void) | undefined;
  let cleared = false;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    closeBrowser: () =>
      new Promise<void>((resolve) => {
        closedBrowser = true;

        resolve();
      }),
    scheduleTimeout: (fn) => {
      scheduled = fn;
      return () => {
        cleared = true;
        scheduled = undefined;
      };
    },
  });

  const pendingResult = new Promise<unknown>((resolve) => {
    state.pending = resolve;
  });

  handlers.onBrowserFinished();
  expect(scheduled).toBeDefined();

  handlers.onLink({ url: `${callbackUrl}?code=race` });
  expect(cleared).toBe(true);
  expect(closedBrowser).toBe(true);
  expect(await pendingResult).toEqual({
    type: 'success',
    url: `${callbackUrl}?code=race`,
  });
});

test('browserFinished resolves cancel once grace window elapses with no callback', async () => {
  const state: {
    pending: ((result: OpenAuthSessionResult) => void) | undefined;
  } = { pending: undefined };
  let scheduled: (() => void) | undefined;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    scheduleTimeout: (fn) => {
      scheduled = fn;
      return () => {
        scheduled = undefined;
      };
    },
  });

  const pendingResult = new Promise<unknown>((resolve) => {
    state.pending = resolve;
  });
  handlers.onBrowserFinished();
  scheduled?.();
  expect(await pendingResult).toEqual({ type: 'cancel' });
});

test('createShareLink forwards title, text, and resolved url to native Share', async () => {
  const calls: unknown[] = [];
  const shareLink = createShareLink(policy, {
    share: (options) =>
      new Promise((resolve) => {
        calls.push(options);
        resolve({});
      }),
  });
  await shareLink('/space/abc', {
    title: 'Friday game night',
    text: 'Join Friday game night',
  });
  expect(calls).toEqual([
    {
      url: 'https://www.example.test/space/abc',
      title: 'Friday game night',
      text: 'Join Friday game night',
    },
  ]);
});

test('createShareLink treats user cancellation as a clean no-op', async () => {
  const shareLink = createShareLink(policy, {
    share: () => Promise.reject(new Error('Share canceled')),
  });
  await expect(shareLink('/space/abc')).resolves.toBeUndefined();
});
