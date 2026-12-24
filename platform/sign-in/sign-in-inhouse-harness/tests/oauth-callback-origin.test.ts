import { describe, expect, test } from 'bun:test';
import { createInProcessOpenAuthSession } from '@platform/sign-in-inhouse-client/in-process-open-auth-session';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { googleEndpointsFor } from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { oauthClientCallbackUrl } from '@platform/sign-in-inhouse-shared/oauth-client-callback-url';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { Hono } from 'hono';
import { ALICE_EMAIL, simulatedGoogle } from './simulated-google';

const AUTH_ORIGIN = 'https://auth.example.test';
const API = 'https://api.example.test';
const WEB = 'https://www.example.test';
const APEX = 'https://example.test';
const ADMIN = 'https://admin.example.test';
const IDP_URL = 'https://accounts.idp.test';
const PREFIX = '/api';
const SECRET = 'auth-system-secret-0123456789abcdef';
const CLIENT_ID = 'cid.apps.googleusercontent.com';
const CLIENT_SECRET = 'csecret';
const START_MS = 1_767_225_600_000;
const ACCOUNT = { email: ALICE_EMAIL };
const REGISTERED_CALLBACK = `${AUTH_ORIGIN}${PREFIX}/auth/callback/google`;

type Wire = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

function hrefOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function deployment(args: {
  readonly sql: SqlClient;
  readonly origin: string;
  readonly wire: Wire;
  readonly ids: string;
}): Hono {
  let nextId = 0;
  const { clock } = createHarnessClock({ startMs: START_MS });
  const app = new Hono();
  app.route(
    PREFIX,
    createAuthApp({
      getSql: () => args.sql,
      clock,
      createId: () => `${args.ids}-${(nextId += 1)}`,
      http: { fetch: (input, init) => args.wire(input, init) },
      secret: SECRET,
      baseURL: args.origin,
      publicPathPrefix: PREFIX,
      trustedOrigins: [args.origin, WEB, APEX],
      providers: {
        google: {
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          endpoints: googleEndpointsFor(IDP_URL),
        },
      },
      callbackOrigin: AUTH_ORIGIN,
    })
  );
  return app;
}

async function bootProduction(): Promise<{ readonly wire: Wire }> {
  const { clock } = createHarnessClock({ startMs: START_MS });
  const google = simulatedGoogle({
    origin: IDP_URL,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUris: [REGISTERED_CALLBACK],
    clock,
  });
  const hosts = new Map<string, Hono>();
  const wire: Wire = async (input, init) => {
    const href = hrefOf(input);
    const request =
      input instanceof Request && init === undefined
        ? input
        : new Request(href, init);
    const origin = new URL(href).origin;
    if (origin === IDP_URL) return await google(request);
    const host = hosts.get(origin);
    if (host === undefined) throw new Error(`no route to ${href}`);
    return await host.request(request);
  };
  const sql = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await reconcileIdpSqlite(sql);
  const product = deployment({ sql, origin: API, wire, ids: 'prd' });
  hosts.set(API, product);
  hosts.set(AUTH_ORIGIN, product);
  hosts.set(ADMIN, deployment({ sql, origin: ADMIN, wire, ids: 'admin' }));
  return { wire };
}

function launchUrl(api: string, callbackUrl: string): string {
  return `${api}${PREFIX}/auth/oauth/launch?provider=google&callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

async function signIn(
  wire: Wire,
  api: string,
  callbackUrl: string
): Promise<string> {
  const result = await createInProcessOpenAuthSession({
    fetch: wire,
    account: ACCOUNT,
  })(launchUrl(api, callbackUrl), callbackUrl);
  expect(result.type).toBe('success');
  const appUrl = result.type === 'success' ? (result.url ?? '') : '';
  expect(appUrl.startsWith(callbackUrl.split('?')[0] ?? callbackUrl)).toBe(
    true
  );
  return new URL(appUrl).searchParams.get('code') ?? '';
}

async function exchange(wire: Wire, api: string, code: string) {
  return await wire(`${api}${PREFIX}/auth/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

describe('oauth callback origin (black-box)', () => {
  test('the launch names the registered callback and an untagged state', async () => {
    const { wire } = await bootProduction();
    const callbackUrl = oauthClientCallbackUrl(WEB, 'myapp');
    const launch = await wire(launchUrl(API, callbackUrl), {
      redirect: 'manual',
    });
    expect(launch.status).toBe(302);
    const authorize = new URL(launch.headers.get('location') ?? '');
    expect(authorize.searchParams.get('redirect_uri')).toBe(
      REGISTERED_CALLBACK
    );
    expect(authorize.searchParams.get('state')).not.toContain('.');
  });

  test.each([WEB, APEX])(
    'a sign-in from %s finishes on the auth host and returns home',
    async (webOrigin) => {
      const { wire } = await bootProduction();
      const code = await signIn(
        wire,
        API,
        oauthClientCallbackUrl(webOrigin, 'myapp')
      );
      expect(code.length).toBeGreaterThan(0);
      expect((await exchange(wire, API, code)).ok).toBe(true);
    }
  );

  test.each([
    'https://accounts.idp.test.evil.example/token',
    'https://accounts.idp.test@evil.example/token',
  ])(
    'a lookalike IdP URL %s is not the identity provider',
    async (lookalike) => {
      const { wire } = await bootProduction();
      await expect(wire(lookalike)).rejects.toThrow(`no route to ${lookalike}`);
    }
  );

  test('an admin sign-in finishes on the auth host and returns to admin', async () => {
    const { wire } = await bootProduction();
    const code = await signIn(
      wire,
      ADMIN,
      oauthClientCallbackUrl(ADMIN, 'myapp')
    );
    expect(code.length).toBeGreaterThan(0);
    expect((await exchange(wire, ADMIN, code)).ok).toBe(true);
  });
});
