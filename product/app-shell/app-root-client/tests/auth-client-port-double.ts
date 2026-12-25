import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionStore,
} from '@platform/sign-in-shared/auth-session-state';

function inertAuthSession(): AuthSessionStore {
  return {
    getSnapshot: () => AUTH_SESSION_INITIAL,
    subscribe: () => () => undefined,
    refresh: async () => undefined,
  };
}

export function authClientPortDouble(
  overrides: Partial<AuthClientPort> = {}
): AuthClientPort {
  return {
    provider: 'test-port',
    session: inertAuthSession(),
    signIn: async () => undefined,
    requestEmailLink: async () => undefined,
    signInWithEmailLink: async () => undefined,
    signOut: async () => undefined,
    signOutEverywhere: async () => undefined,
    listIdentities: async () => [],
    prepareLink: async () => undefined,
    linkProvider: async () => undefined,
    unlinkProvider: async () => [],
    createSeparateAccount: async () => undefined,
    getFreshToken: async () => null,
    ...overrides,
  };
}
