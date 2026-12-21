import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionStore,
} from '@pkgs/auth-root-shared-ts/auth-session-state';

function inertAuthSession(): AuthSessionStore {
  return {
    getSnapshot: () => AUTH_SESSION_INITIAL,
    subscribe: () => () => undefined,
    refresh: () => Promise.resolve(undefined),
  };
}

export function authClientPortDouble(
  overrides: Partial<AuthClientPort> = {}
): AuthClientPort {
  return {
    provider: 'test-port',
    session: inertAuthSession(),
    signIn: () => Promise.resolve(undefined),
    requestEmailLink: () => Promise.resolve(undefined),
    signInWithEmailLink: () => Promise.resolve(undefined),
    signOut: () => Promise.resolve(undefined),
    signOutEverywhere: () => Promise.resolve(undefined),
    listIdentities: () => Promise.resolve([]),
    prepareLink: () => Promise.resolve(undefined),
    linkProvider: () => Promise.resolve(undefined),
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: () => Promise.resolve(undefined),
    getFreshToken: () => Promise.resolve(null),
    ...overrides,
  };
}
