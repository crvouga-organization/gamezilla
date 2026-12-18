import { readInhouseAuthConfig } from '@pkgs/auth-inhouse-server-ts/inhouse-auth-config';
import type { AuthProviderEnv } from '@pkgs/auth-root-shared-ts/auth-provider-module';

export async function validateAppAuthConfig(args: {
  readonly readSecret: AuthProviderEnv['readSecret'];
  readonly isProduction: boolean;
}): Promise<void> {
  await readInhouseAuthConfig({
    readSecret: args.readSecret,
    isProduction: args.isProduction,
    apiOrigin: '',
    apiPathPrefix: '/api',
    clientOrigins: [],
    clientSchemes: [],
    clock: { now: () => 0 },
    createId: () => '',
    http: {
      fetch: () => Promise.reject(new Error('unexpected http fetch')),
    },
    getSql: () => {
      throw new Error('unexpected sql access');
    },
    onUserChanged: () =>
      Promise.reject(new Error('unexpected user change callback')),
    onProviderTokenReleased: () =>
      Promise.reject(new Error('unexpected provider token release')),
  });
}
