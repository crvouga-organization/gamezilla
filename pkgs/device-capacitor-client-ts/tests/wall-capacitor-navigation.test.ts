import { expect, test } from 'bun:test';
import {
  createAuthNavigationHandlers,
  createAuthSessionOpener,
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

test('browserFinished arriving just before appUrlOpen waits for grace window so OAuth callback succeeds', async () => {
  const state: {
    pending:
      | ((
          result:
            | { readonly type: 'success'; readonly url: string }
            | { readonly type: 'cancel' }
        ) => void)
      | undefined;
    received?: boolean;
  } = { pending: undefined, received: false };
  let closedBrowser = false;
  let scheduled: (() => void) | undefined;
  let cleared = false;
  const fakeSetTimeout = ((fn: () => void) => {
    scheduled = fn;
    return 1 as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  const fakeClearTimeout = (() => {
    cleared = true;
    scheduled = undefined;
  }) as typeof clearTimeout;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    closeBrowser: async () => {
      closedBrowser = true;
    },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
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
    pending:
      | ((
          result:
            | { readonly type: 'success'; readonly url: string }
            | { readonly type: 'cancel' }
        ) => void)
      | undefined;
  } = { pending: undefined };
  let scheduled: (() => void) | undefined;
  const fakeSetTimeout = ((fn: () => void) => {
    scheduled = fn;
    return 1 as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  const handlers = createAuthNavigationHandlers(policy, state, {
    presentRoute: () => undefined,
    setTimeout: fakeSetTimeout,
    clearTimeout: (() => undefined) as typeof clearTimeout,
  });

  const pendingResult = new Promise<unknown>((resolve) => {
    state.pending = resolve;
  });
  handlers.onBrowserFinished();
  scheduled?.();
  expect(await pendingResult).toEqual({ type: 'cancel' });
});
