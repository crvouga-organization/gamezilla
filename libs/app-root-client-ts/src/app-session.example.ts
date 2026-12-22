import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_EXTERNAL_USER_ID_KEY,
  SESSION_REFRESHED_AT_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import type { AuthSessionState } from '@pkgs/auth-root-shared-ts/auth-session-state';
import type { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';

export const EXAMPLE_ACCOUNT_ID = '5a1e0000-0000-4000-8000-000000000001';
export const EXAMPLE_DEVICE_ID = 'de71ce00-0000-4000-8000-000000000001';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export async function storeExampleSession(
  storage: SecureStorageStore,
  now: number
): Promise<void> {
  await storage.write(DEVICE_ID_KEY, EXAMPLE_DEVICE_ID);
  await storage.write(LAST_LOCAL_ACCOUNT_ID_KEY, EXAMPLE_ACCOUNT_ID);
  await storage.write(SESSION_TOKEN_KEY, 'example-session');
  await storage.write(SESSION_EXTERNAL_USER_ID_KEY, 'example-account');
  await storage.write(
    SESSION_EXPIRES_AT_KEY,
    new Date(now + SESSION_MS).toISOString()
  );
  await storage.write(SESSION_REFRESHED_AT_KEY, String(now));
}

function sessionOf(
  visitor: 'guest' | 'account',
  now: number
): AuthSessionState {
  if (visitor === 'guest')
    return { session: null, isHydrated: true, error: null };
  return {
    session: {
      externalUserId: 'example-account',
      accountId: EXAMPLE_ACCOUNT_ID,
      email: 'avery@example.com',
      expiresAt: new Date(now + SESSION_MS),
      authenticatedAt: new Date(now),
    },
    isHydrated: true,
    error: null,
  };
}

export function exampleAuthClient(
  visitor: 'guest' | 'account',
  now: number
): AuthClientPort {
  const state = sessionOf(visitor, now);
  const done = (): Promise<void> => Promise.resolve();
  return {
    provider: 'storybook',
    session: {
      getSnapshot: () => state,
      subscribe: () => () => undefined,
      refresh: done,
    },
    signIn: done,
    requestEmailLink: done,
    signInWithEmailLink: done,
    signOut: done,
    signOutEverywhere: done,
    listIdentities: () => Promise.resolve([]),
    prepareLink: done,
    linkProvider: done,
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: done,
    getFreshToken: () =>
      Promise.resolve(visitor === 'guest' ? null : 'example-session'),
  };
}
