import type { SignInOptions } from '@platform/sign-in-shared/auth-client-port';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import type { SignInTriggerResult } from '@product/auth-shared/types';
import { useAuthClientPort } from './auth-client-provider';

export function useSignIn(): {
  signInWith: (
    provider: OauthProviderId,
    options?: SignInOptions
  ) => Promise<SignInTriggerResult>;
  createSeparateAccount: (
    pendingLinkToken: string
  ) => Promise<SignInTriggerResult>;
} {
  const port = useAuthClientPort();
  return {
    signInWith: async (provider, options) => {
      await port.signIn(provider, options);
      return 'completed' as const;
    },
    createSeparateAccount: async (token) => {
      await port.createSeparateAccount(token);
      return 'completed' as const;
    },
  };
}
