import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthSessionStore } from '@platform/sign-in-shared/auth-session-state';

function unused(name: string): () => Promise<never> {
  return async () => {
    throw new Error(`${name} is not used by this test`);
  };
}

export function authClientPortDouble(args: {
  readonly provider: string;
  readonly session: AuthSessionStore;
}): AuthClientPort {
  return {
    provider: args.provider,
    session: args.session,
    signIn: unused('signIn'),
    requestEmailLink: unused('requestEmailLink'),
    signInWithEmailLink: unused('signInWithEmailLink'),
    signOut: unused('signOut'),
    signOutEverywhere: unused('signOutEverywhere'),
    listIdentities: unused('listIdentities'),
    prepareLink: unused('prepareLink'),
    linkProvider: unused('linkProvider'),
    unlinkProvider: unused('unlinkProvider'),
    createSeparateAccount: unused('createSeparateAccount'),
    getFreshToken: unused('getFreshToken'),
  };
}
