import { IDP_PROVIDER_LABEL } from '@platform/sign-in-inhouse-shared/provider-label';
import { buildAuthTrustedOrigins } from '@platform/sign-in-inhouse-shared/trusted-origins';
import type {
  AuthProvider,
  AuthProviderEnv,
  AuthProviderModule,
} from '@platform/sign-in-shared/auth-provider-module';
import { OAUTH_PROVIDER_IDS } from '@platform/sign-in-shared/sign-in-method';
import { Hono } from 'hono';
import { createAuthApp } from './create-auth-app';
import {
  createAuthServerAdapter,
  type LinkedSessionPrefetchHook,
} from './create-auth-server-adapter';
import type { EmailLinkDelivery } from './email-link-delivery';
import type { InhouseAuthConfig } from './inhouse-auth-config';
import { readInhouseAuthConfig } from './inhouse-auth-config';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import { passkeyRelyingParty } from './passkey-relying-party';
import { reconcileIdpPostgres } from './reconcile-idp-postgres';
import { createOauthProviders } from './registry';

const AUTH_PATH_PREFIX = '/auth';

export type InhouseAuthProviderOptions = {
  readonly sessionLifetimeMs?: number;
  readonly emailLinks?: (
    env: AuthProviderEnv
  ) => EmailLinkDelivery | Promise<EmailLinkDelivery>;
  readonly passkeys?: { readonly name: string };
  readonly linkAppAccount?: boolean;
  readonly onLinkedSessionPrefetch?: LinkedSessionPrefetchHook;
};

type OfferedMethods = {
  readonly emailLinks: EmailLinkDelivery | undefined;
  readonly passkeys: PasskeyRelyingParty | undefined;
};

function authAppFor(
  env: AuthProviderEnv,
  config: InhouseAuthConfig,
  options: InhouseAuthProviderOptions,
  offered: OfferedMethods
): Hono {
  const { sessionLifetimeMs } = options;
  const { emailLinks, passkeys } = offered;
  return createAuthApp({
    getSql: env.getSql,
    clock: env.clock,
    createId: env.createId,
    http: env.http,
    secret: config.secret,
    ...(sessionLifetimeMs === undefined ? {} : { sessionLifetimeMs }),
    baseURL: env.apiOrigin,
    publicPathPrefix: env.apiPathPrefix,
    trustedOrigins: buildAuthTrustedOrigins({
      apiBaseURL: env.apiOrigin,
      clientWebOrigins: env.clientOrigins,
      clientSchemes: env.clientSchemes,
    }),
    providers: config.providers,
    onUserChanged: env.onUserChanged,
    onProviderTokenReleased: env.onProviderTokenReleased,
    ...(config.callbackOrigin === undefined
      ? {}
      : { callbackOrigin: config.callbackOrigin }),
    ...(config.syntheticMonitor === undefined
      ? {}
      : { syntheticMonitor: config.syntheticMonitor }),
    ...(emailLinks === undefined ? {} : { emailLinks }),
    ...(passkeys === undefined ? {} : { passkeys }),
  });
}

function signInMethodsFor(
  config: InhouseAuthConfig,
  { emailLinks, passkeys }: OfferedMethods
): AuthProvider['signInMethods'] {
  return [
    ...OAUTH_PROVIDER_IDS.filter((id) => config.providers[id] !== undefined),
    ...(emailLinks === undefined ? [] : (['email'] as const)),
    ...(passkeys === undefined ? [] : (['passkey'] as const)),
  ];
}

async function createInhouseAuthProvider(
  env: AuthProviderEnv,
  options: InhouseAuthProviderOptions
): Promise<AuthProvider> {
  const config = await readInhouseAuthConfig(env);
  const offered: OfferedMethods = {
    emailLinks: await options.emailLinks?.(env),
    passkeys:
      options.passkeys === undefined
        ? undefined
        : passkeyRelyingParty(options.passkeys.name, env.clientOrigins[0]),
  };
  const app = authAppFor(env, config, options, offered);
  const hosted =
    env.apiPathPrefix === '' ? app : new Hono().route(env.apiPathPrefix, app);
  const oauth = createOauthProviders({
    config: config.providers,
    http: env.http,
    clock: env.clock,
  });
  return {
    server: createAuthServerAdapter({
      getSql: env.getSql,
      clock: env.clock,
      createId: env.createId,
      secret: config.secret,
      ...(config.syntheticMonitor === undefined
        ? {}
        : { syntheticMonitor: config.syntheticMonitor }),
      ...(options.linkAppAccount === true ? { linkAppAccount: true } : {}),
      ...(options.onLinkedSessionPrefetch === undefined
        ? {}
        : { onLinkedSessionPrefetch: options.onLinkedSessionPrefetch }),
    }),
    signInMethods: signInMethodsFor(config, offered),
    handler: {
      pathPrefix: AUTH_PATH_PREFIX,
      fetch: async (request) => await hosted.fetch(request),
    },
    revokeProviderToken: async (released) =>
      (await oauth.get(released.provider)?.revoke(released.refreshToken)) ??
      'rejected',
  };
}

export function inhouseAuthProviderWith(
  options: InhouseAuthProviderOptions
): AuthProviderModule {
  return {
    provider: IDP_PROVIDER_LABEL,
    create: (env) => createInhouseAuthProvider(env, options),
    reconcilePostgres: ({ sqlClient, dbScope }) =>
      reconcileIdpPostgres(sqlClient, {
        dbScope,
        skipAdvisoryLock: true,
        alreadyInTransaction: false,
      }),
  };
}

export const INHOUSE_AUTH_PROVIDER: AuthProviderModule =
  inhouseAuthProviderWith({});

export function inhouseAuthProvider(
  sessionLifetimeMs: number
): AuthProviderModule {
  return inhouseAuthProviderWith({ sessionLifetimeMs });
}
