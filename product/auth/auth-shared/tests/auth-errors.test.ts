import { expect, test } from 'bun:test';
import {
  accountSyncActor,
  localSyncActor,
  serviceSyncActor,
  sessionAccountId,
  syncActorOf,
} from '@product/auth-shared/auth-context';
import {
  HOSTED_SIGN_IN_UNAVAILABLE_REASON,
  HostedAuthNotConfiguredError,
  isHostedAuthNotConfiguredError,
} from '@product/auth-shared/auth-errors';
import {
  isUnauthorizedRefreshError,
  RefreshAuthError,
  refreshAuth,
} from '@product/auth-shared/refresh-auth-fetch';
import { UnauthorizedError } from '@product/auth-shared/unauthorized-error';

function fakeFetch(status: number, body: string) {
  return async () => new Response(body, { status });
}

test('HostedAuthNotConfiguredError exposes defaults, custom messages, and type guard', () => {
  const defaultErr = new HostedAuthNotConfiguredError();
  expect(defaultErr.name).toBe('HostedAuthNotConfiguredError');
  expect(defaultErr.code).toBe('hosted_auth_not_configured');
  expect(defaultErr.message).toBe(HOSTED_SIGN_IN_UNAVAILABLE_REASON);
  expect(isHostedAuthNotConfiguredError(defaultErr)).toBe(true);
  expect(isHostedAuthNotConfiguredError(new Error('other'))).toBe(false);

  const customErr = new HostedAuthNotConfiguredError('missing API URL');
  expect(customErr.message).toBe('missing API URL');
  expect(() => new HostedAuthNotConfiguredError('')).toThrow();
});

test('UnauthorizedError sets default and custom messages', () => {
  const defaultErr = new UnauthorizedError();
  expect(defaultErr.name).toBe('UnauthorizedError');
  expect(defaultErr.message).toBe('Unauthorized');

  const customErr = new UnauthorizedError('session expired');
  expect(customErr.message).toBe('session expired');
});

test('RefreshAuthError validates status and classifies unauthorized responses', () => {
  const unauth = new RefreshAuthError(401, 'expired');
  expect(unauth.name).toBe('RefreshAuthError');
  expect(unauth.status).toBe(401);
  expect(unauth.message).toBe('expired');
  expect(isUnauthorizedRefreshError(unauth)).toBe(true);
  expect(isUnauthorizedRefreshError(new RefreshAuthError(403, 'denied'))).toBe(
    true
  );
  expect(isUnauthorizedRefreshError(new RefreshAuthError(500, 'oops'))).toBe(
    false
  );
  expect(isUnauthorizedRefreshError(new Error('other'))).toBe(false);
  expect(() => new RefreshAuthError(401.5, 'bad status')).toThrow();
});

test('refreshAuth handles success and error responses', async () => {
  const baseArgs = {
    apiUrl: 'https://example.test/',
    bearerToken: 'token-1',
    deviceId: 'device-1',
    deviceSnapshot: { platform: 'web' },
  };

  const ok = await refreshAuth({
    ...baseArgs,
    fetchFn: fakeFetch(200, JSON.stringify({ accountId: 'acct-1' })),
  });
  expect(ok).toEqual({ accountId: 'acct-1' });

  await expect(
    refreshAuth({ ...baseArgs, fetchFn: fakeFetch(502, 'not-json') })
  ).rejects.toBeInstanceOf(RefreshAuthError);

  await expect(
    refreshAuth({
      ...baseArgs,
      fetchFn: fakeFetch(401, JSON.stringify({ error: 'revoked' })),
    })
  ).rejects.toThrow('revoked');

  await expect(
    refreshAuth({
      ...baseArgs,
      fetchFn: fakeFetch(500, JSON.stringify({ error: 123 })),
    })
  ).rejects.toBeInstanceOf(RefreshAuthError);

  await expect(
    refreshAuth({ ...baseArgs, fetchFn: fakeFetch(200, '[]') })
  ).rejects.toBeInstanceOf(RefreshAuthError);
});

test('auth context helpers derive session accounts and service or auth sync actors', () => {
  expect(sessionAccountId(null)).toBeNull();
  expect(sessionAccountId({ accountId: 'a1', isAnon: true })).toBeNull();
  expect(sessionAccountId({ accountId: 'a1', isAnon: false })).toBe('a1');

  expect(() => serviceSyncActor('')).toThrow();
  expect(serviceSyncActor('worker-1')).toEqual({
    actorId: 'worker-1',
    deviceId: 'worker-1',
    accountId: null,
    isAnon: true,
  });

  expect(
    syncActorOf({
      synthetic: true,
      deviceId: 'd1',
      accountId: 'a1',
      myId: 'a1',
      isAnon: false,
      authenticatedAtMs: 123,
    })
  ).toEqual({
    synthetic: true,
    actorId: 'a1',
    deviceId: 'd1',
    accountId: 'a1',
    isAnon: false,
    authenticatedAtMs: 123,
  });
  expect(
    syncActorOf({
      deviceId: 'd2',
      accountId: null,
      myId: 'u2',
      isAnon: true,
      authenticatedAtMs: null,
    })
  ).toEqual({
    actorId: 'u2',
    deviceId: 'd2',
    accountId: null,
    isAnon: true,
  });
});

test('accountSyncActor and localSyncActor derive signed-in and anonymous actors', () => {
  expect(accountSyncActor({ accountId: 'a1', deviceId: 'd1' })).toEqual({
    actorId: 'a1',
    deviceId: 'd1',
    accountId: 'a1',
    isAnon: false,
  });
  expect(
    localSyncActor({
      accountId: null,
      deviceId: 'd1',
      userId: 'u1',
      sessionToken: null,
    })
  ).toEqual({
    actorId: 'u1',
    deviceId: 'd1',
    accountId: null,
    isAnon: true,
  });
  expect(
    localSyncActor({
      accountId: 'a1',
      deviceId: 'd1',
      userId: 'u1',
      sessionToken: 'tok',
    })
  ).toEqual({
    actorId: 'a1',
    deviceId: 'd1',
    accountId: 'a1',
    isAnon: false,
  });
});

test('local writes retain an offline owner without treating a missing credential or owner as signed in', () => {
  const device = { deviceId: 'device', userId: 'local' };
  const actor = (accountId: string | null, sessionToken: string | null) =>
    localSyncActor({ ...device, accountId, sessionToken });
  const signedIn = accountSyncActor({
    deviceId: device.deviceId,
    accountId: 'owner',
  });
  expect(actor('owner', 'valid')).toEqual(signedIn);
  expect(actor('owner', null)).toEqual({ ...signedIn, isAnon: true });
  expect(actor('owner', '')).toEqual({ ...signedIn, isAnon: true });
  expect(actor('owner', 'restored')).toEqual(signedIn);
  const signedOut = {
    actorId: device.userId,
    accountId: null,
    deviceId: device.deviceId,
    isAnon: true,
  };
  expect(actor(null, null)).toEqual(signedOut);
  expect(actor(null, 'stale')).toEqual(signedOut);
  expect(actor('', 'stale')).toEqual(signedOut);
});
