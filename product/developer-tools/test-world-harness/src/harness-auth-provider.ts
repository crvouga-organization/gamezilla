import { inhouseAuthProviderWith } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { HarnessComposition } from './composition';

export const HARNESS_WEB_ORIGIN = 'https://harness.local';

export function harnessAuthProvider(
  composition: HarnessComposition
): AuthProviderModule {
  if (composition.authProvider !== undefined) return composition.authProvider;
  const provider = inhouseAuthProviderWith({
    passkeys: { name: 'Harness' },
    ...(composition.emailLinks === undefined
      ? {}
      : { emailLinks: composition.emailLinks }),
  });
  return {
    ...provider,
    create: (env) =>
      provider.create({
        ...env,
        clientOrigins: [HARNESS_WEB_ORIGIN, ...env.clientOrigins],
      }),
  };
}
