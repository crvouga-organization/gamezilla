import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AUTH_SSO_POPUP_BLOCKED_ERROR } from '@platform/sign-in-inhouse-client/auth-client-http';
import {
  clearBearerOnUnauthorizedSession,
  createInhouseAuthClient,
} from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import {
  createBearerTokenStore,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type { OpenAuthSession } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';

const BASE_URL = 'http://auth.test';
const CALLBACK = 'myapp://sso-callback';

function gestureStrictOpenAuthSession(
  inner: OpenAuthSession,
  openedBeforeAwait: { value: boolean }
): OpenAuthSession {
  return async (authorizationUrl, callbackUrl) => {
    if (openedBeforeAwait.value) {
      throw new Error(AUTH_SSO_POPUP_BLOCKED_ERROR);
    }
    openedBeforeAwait.value = true;
    return inner(authorizationUrl, callbackUrl);
  };
}

describe('createInhouseAuthClient / oauth', () => {
  test('opens auth session before bearer clear (launch-first)', async () => {
    let openCalledBeforeFetch = false;
    let fetchCalled = false;
    const port = createInhouseAuthClient({
      baseURL: BASE_URL,
      ...createHarnessClock(),
      fetch: async () => {
        fetchCalled = true;
        return new Response(JSON.stringify({ token: 'session-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
      bearerStore: createBearerTokenStore({ storageKey: 'myapp.auth.bearer' }),
      callbackUrl: CALLBACK,
      openAuthSession: async (authorizationUrl) => {
        openCalledBeforeFetch = !fetchCalled;
        expect(authorizationUrl).toContain('/auth/oauth/launch');
        return {
          type: 'success',
          url: `${CALLBACK}?code=exchange-code`,
        };
      },
    });

    await port.signIn('google');
    expect(openCalledBeforeFetch).toBe(true);
    expect(fetchCalled).toBe(true);
  });

  test('await-before-open is blocked by gesture-strict session', async () => {
    const openedBeforeAwait = { value: true };
    const session = gestureStrictOpenAuthSession(
      async () => ({ type: 'success', url: `${CALLBACK}?code=x` }),
      openedBeforeAwait
    );
    await expect(session('http://launch', CALLBACK)).rejects.toThrow(
      AUTH_SSO_POPUP_BLOCKED_ERROR
    );
  });
});

describe('createInhouseAuthClient / oauth', () => {
  // regression: a-cancelled-connection-gave-no-reason
  test('cancel maps to cancelled', async () => {
    const port = createInhouseAuthClient({
      baseURL: BASE_URL,
      ...createHarnessClock(),
      fetch: async () =>
        new Response(JSON.stringify({ token: 't' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      bearerStore: createBearerTokenStore({ storageKey: 'myapp.auth.bearer' }),
      callbackUrl: CALLBACK,
      openAuthSession: async () => ({ type: 'cancel' }),
    });

    await expect(port.signIn('google')).rejects.toMatchObject({
      code: AUTH_ERROR.cancelled,
    });
  });

  test('blocked popup maps to AUTH_SSO_POPUP_BLOCKED_ERROR', async () => {
    const port = createInhouseAuthClient({
      baseURL: BASE_URL,
      ...createHarnessClock(),
      fetch: async () => new Response('{}', { status: 404 }),
      bearerStore: createBearerTokenStore({ storageKey: 'myapp.auth.bearer' }),
      callbackUrl: CALLBACK,
      openAuthSession: async () => {
        throw new Error(AUTH_SSO_POPUP_BLOCKED_ERROR);
      },
    });

    await expect(port.signIn('google')).rejects.toThrow(
      AUTH_SSO_POPUP_BLOCKED_ERROR
    );
  });

  test('missing code in callback maps to cancelled', async () => {
    const port = createInhouseAuthClient({
      baseURL: BASE_URL,
      ...createHarnessClock(),
      fetch: async () =>
        new Response(JSON.stringify({ token: 't' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      bearerStore: createBearerTokenStore({ storageKey: 'myapp.auth.bearer' }),
      callbackUrl: CALLBACK,
      openAuthSession: async () => ({
        type: 'success',
        url: `${CALLBACK}?state=missing-code`,
      }),
    });

    await expect(port.signIn('google')).rejects.toMatchObject({
      code: AUTH_ERROR.cancelled,
    });
  });
});

describe('clearBearerOnUnauthorizedSession', () => {
  test('401/403 clear dead IdP bearer so sync can fall back to anon', async () => {
    const storage = createInMemoryAuthClientStorage();
    const bearerStore = createBearerTokenStore({
      storage,
      storageKey: 'myapp.auth.bearer',
    });
    await bearerStore.write('dead-idp-token');

    await clearBearerOnUnauthorizedSession(bearerStore, 401);
    expect(await bearerStore.read()).toBeNull();

    await bearerStore.write('still-dead');
    await clearBearerOnUnauthorizedSession(bearerStore, 403);
    expect(await bearerStore.read()).toBeNull();
  });

  test('non-auth session failures keep the bearer (offline / 5xx)', async () => {
    const storage = createInMemoryAuthClientStorage();
    const bearerStore = createBearerTokenStore({
      storage,
      storageKey: 'myapp.auth.bearer',
    });
    await bearerStore.write('maybe-live');

    await clearBearerOnUnauthorizedSession(bearerStore, 503);
    expect(await bearerStore.read()).toBe('maybe-live');
  });
});

test('deferred account linking reuses a prepared ticket only within its client', async () => {
  const bearerStore = createBearerTokenStore({
    storage: createInMemoryAuthClientStorage(),
    storageKey: 'myapp.auth.bearer',
  });
  await bearerStore.write('sample');
  let requests = 0;
  const client = () =>
    createInhouseAuthClient({
      baseURL: BASE_URL,
      ...createHarnessClock(),
      bearerStore,
      callbackUrl: CALLBACK,
      openAuthSession: async () => ({ type: 'cancel' }),
      fetch: async () => {
        requests += 1;
        return Response.json({
          ticket: 'example',
          expiresAt: '2099-01-01T00:00:00Z',
        });
      },
    });
  const first = client();
  const second = client();
  expect(requests).toBe(0);
  await first.prepareLink();
  await first.prepareLink();
  expect(requests).toBe(1);
  await second.prepareLink();
  expect(requests).toBe(2);
});
