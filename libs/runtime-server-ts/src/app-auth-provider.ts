import { syntheticPopulationSignInMail } from '@libs/synthetic-population-server-ts/sign-in-inbox';
import { inhouseAuthProviderWith } from '@pkgs/auth-inhouse-server-ts/inhouse-auth-provider';
import { idpSchema } from '@pkgs/auth-inhouse-shared-ts/tables';
import type { AuthProviderModule } from '@pkgs/auth-root-shared-ts/auth-provider-module';

export const APP_AUTH_SCHEMA = idpSchema;

export const APP_AUTH_PROVIDER: AuthProviderModule = inhouseAuthProviderWith({
  linkAppAccount: true,
  emailLinks: (env) =>
    syntheticPopulationSignInMail({
      getDb: env.getSql,
      ports: { clock: env.clock, createId: env.createId },
    }),
});
