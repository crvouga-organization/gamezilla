import {
  INHOUSE_AUTH_PROVIDER,
  inhouseAuthProviderWith,
} from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { HarnessComposition } from './composition';

export function harnessAuthProvider(
  composition: HarnessComposition
): AuthProviderModule {
  if (composition.authProvider !== undefined) return composition.authProvider;
  return composition.emailLinks === undefined
    ? INHOUSE_AUTH_PROVIDER
    : inhouseAuthProviderWith({ emailLinks: composition.emailLinks });
}
