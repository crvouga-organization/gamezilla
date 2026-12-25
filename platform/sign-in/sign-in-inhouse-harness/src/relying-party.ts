// @io-wall-ok random

import type { HttpClient } from '@platform/http-client-shared/types';
import type { AppleProviderConfig } from '@platform/sign-in-inhouse-server/apple-oauth';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import type { EmailLinkDelivery } from '@platform/sign-in-inhouse-server/email-link-delivery';
import {
  appleEndpointsFor,
  googleEndpointsFor,
} from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Ports } from '@platform/test-runtime-shared/runtime-types';
import { Hono } from 'hono';
import {
  APPLE_CLIENT_ID,
  APPLE_KEY_ID,
  APPLE_ORIGIN,
  APPLE_TEAM_ID,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_ORIGIN,
} from './provider-settings';

export const EXAMPLE_APP_NAME = 'Auth Example App';

export const AUTH_SYSTEM_BASE_URL = 'http://auth.test';
export const AUTH_SYSTEM_PATH_PREFIX = '/api';
export const AUTH_SYSTEM_SECRET = 'auth-system-secret-0123456789abcdef';
export const AUTH_SYSTEM_CALLBACK_URL = 'myapp://sso-callback';
const AUTH_SYSTEM_TRUSTED_ORIGINS: readonly string[] = [
  AUTH_SYSTEM_BASE_URL,
  'myapp://',
  'http://localhost:5173',
  'http://callback.test',
];
export const EXAMPLE_APP_API = `${AUTH_SYSTEM_BASE_URL}${AUTH_SYSTEM_PATH_PREFIX}`;

export const UNSERVED_EMAIL_DOMAIN = 'unserved.test';

export function exampleAppServes(email: string): boolean {
  return !email.endsWith(`@${UNSERVED_EMAIL_DOMAIN}`);
}

export type AppleClientKeys = {
  readonly privateJwk: JsonWebKey;
  readonly publicJwk: JsonWebKey;
};

async function createAppleClientKeys(): Promise<AppleClientKeys> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const {
    key_ops: _ops,
    ext: _ext,
    ...privateJwk
  } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const { d: _d, ...publicJwk } = privateJwk;
  return { privateJwk, publicJwk };
}

const APPLE_CLIENT_KEYS: Promise<AppleClientKeys> = createAppleClientKeys();

export function sharedAppleKeys(): Promise<AppleClientKeys> {
  return APPLE_CLIENT_KEYS;
}

async function appleRelyingPartyConfig(): Promise<AppleProviderConfig> {
  const keys = await sharedAppleKeys();
  return {
    clientId: APPLE_CLIENT_ID,
    teamId: APPLE_TEAM_ID,
    keyId: APPLE_KEY_ID,
    privateJwk: { ...keys.privateJwk },
    endpoints: appleEndpointsFor(APPLE_ORIGIN),
    issuer: APPLE_ORIGIN,
  };
}

export async function buildExampleApp(
  sql: SqlClient,
  ports: Ports,
  egress: HttpClient,
  emailLinks: EmailLinkDelivery | null
): Promise<Hono> {
  const authApp = createAuthApp({
    getSql: () => sql,
    clock: ports.clock,
    createId: ports.createId,
    http: egress,
    secret: AUTH_SYSTEM_SECRET,
    baseURL: AUTH_SYSTEM_BASE_URL,
    publicPathPrefix: AUTH_SYSTEM_PATH_PREFIX,
    trustedOrigins: AUTH_SYSTEM_TRUSTED_ORIGINS,
    providers: {
      google: {
        clientId: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
        endpoints: googleEndpointsFor(GOOGLE_ORIGIN),
      },
      apple: await appleRelyingPartyConfig(),
    },
    ...(emailLinks === null ? {} : { emailLinks }),
  });
  return new Hono().route(AUTH_SYSTEM_PATH_PREFIX, authApp);
}
