import type { AuthSessionState } from '@platform/auth-shared/auth-session-state';

export function isAuthSessionSignedIn(state: AuthSessionState): boolean {
  return state.isHydrated && state.error === null && state.session !== null;
}

export function authSessionError(state: AuthSessionState): Error | null {
  return state.error;
}
