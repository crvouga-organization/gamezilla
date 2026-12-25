import type { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import type { ComponentProps } from 'solid-js';
export function stubAuthPort(): ComponentProps<
  typeof AuthClientProvider
>['port'] {
  const resolve = () => Promise.resolve();
  return {
    provider: 'test',
    session: {
      getSnapshot: () => ({ isHydrated: true, session: null, error: null }),
      subscribe: () => () => undefined,
      refresh: resolve,
    },
    signIn: resolve,
    requestEmailLink: resolve,
    signInWithEmailLink: resolve,
    signOut: resolve,
    signOutEverywhere: resolve,
    listIdentities: () => Promise.resolve([]),
    prepareLink: resolve,
    linkProvider: resolve,
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: resolve,
    getFreshToken: () => Promise.resolve(null),
  };
}
