import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import type { CreateAuthAppDeps } from '@platform/sign-in-inhouse-server/create-auth-app-types';
import type { EmailInboxEmulator } from '@platform/sign-in-inhouse-server/email-inbox-emulator';
import { createEmailInboxEmulator } from '@platform/sign-in-inhouse-server/email-inbox-emulator';
import type { EmailLinkDelivery } from '@platform/sign-in-inhouse-server/email-link-delivery';
import { fieldOf } from '@platform/sign-in-inhouse-server/json-record';
import type { ProviderIdentity } from '@platform/sign-in-inhouse-server/provider-identity';
import { reconcileIdpPostgres } from '@platform/sign-in-inhouse-server/reconcile-idp-postgres';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import type { Hono } from 'hono';

export const SECRET = 'email-link-test-secret-0123456789abcdef';
export const APP_ORIGIN = 'https://app.example';
export const CALLBACK_URL = `${APP_ORIGIN}/sso-callback`;
export const UNSERVED_ADDRESS = 'carol@unserved.example';

export type Fabric = 'sqlite' | 'postgres';
export const FABRICS: Fabric[] = ['sqlite', 'postgres'];

export type SessionJson = {
  readonly token: string;
  readonly user: { readonly id: string; readonly email: string | null };
};

type FixtureOptions = {
  readonly fabric?: Fabric;
  readonly emailSignIn?: boolean;
  readonly mailDown?: boolean;
  readonly onProviderTokenReleased?: CreateAuthAppDeps['onProviderTokenReleased'];
  readonly onUserChanged?: CreateAuthAppDeps['onUserChanged'];
  readonly onSignedOut?: CreateAuthAppDeps['onSignedOut'];
};

type Post = (
  path: string,
  value: unknown,
  replica?: number,
  headers?: Record<string, string>
) => Promise<Response>;

type MailedToken = (
  email: string,
  extra?: Record<string, string>
) => Promise<string>;

export function googleIdentity(
  email: string,
  emailVerified: boolean
): ProviderIdentity {
  return {
    provider: 'google',
    providerUserId: `google-${email}`,
    email,
    emailVerified,
    isPrivateEmail: false,
    name: null,
    picture: null,
    accessToken: null,
    refreshToken: null,
  };
}

function isSessionJson(value: unknown): value is SessionJson {
  const user = fieldOf(value, 'user');
  const email = fieldOf(user, 'email');
  return (
    typeof fieldOf(value, 'token') === 'string' &&
    typeof fieldOf(user, 'id') === 'string' &&
    (email === null || typeof email === 'string')
  );
}

export async function sessionOf(res: Response): Promise<SessionJson> {
  const body: unknown = await res.json();
  if (!isSessionJson(body)) throw new Error('response is not a session');
  return body;
}

async function openDb(fabric: Fabric): Promise<SqlClient> {
  if (fabric === 'sqlite') {
    const db = SqlClientImplEmulatesSqlite.open({ seed: 41 });
    await reconcileIdpSqlite(db);
    return db;
  }
  const db = SqlClientImplEmulatesPostgres.open({ seed: 41 });
  await reconcileIdpPostgres(db);
  return db;
}

function emailLinkDeliveryFor(
  options: FixtureOptions,
  inbox: EmailInboxEmulator
): EmailLinkDelivery | undefined {
  if (options.emailSignIn === false) return undefined;
  if (options.mailDown !== true) return inbox.delivery;
  return {
    accepts: inbox.delivery.accepts,
    deliver: () => Promise.reject(new Error('Mail is down')),
  };
}

function authDepsFor(args: {
  readonly options: FixtureOptions;
  readonly db: SqlClient;
  readonly clock: CreateAuthAppDeps['clock'];
  readonly createId: CreateAuthAppDeps['createId'];
  readonly inbox: EmailInboxEmulator;
}): CreateAuthAppDeps {
  const { options, db, clock, createId, inbox } = args;
  const delivery = emailLinkDeliveryFor(options, inbox);
  return {
    getSql: () => db,
    clock,
    createId,
    secret: SECRET,
    baseURL: 'https://auth.example',
    trustedOrigins: [APP_ORIGIN],
    providers: {},
    http: { fetch: () => Promise.reject(new Error('Unexpected egress')) },
    ...(options.onProviderTokenReleased === undefined
      ? {}
      : { onProviderTokenReleased: options.onProviderTokenReleased }),
    ...(options.onUserChanged === undefined
      ? {}
      : { onUserChanged: options.onUserChanged }),
    ...(options.onSignedOut === undefined
      ? {}
      : { onSignedOut: options.onSignedOut }),
    ...(delivery === undefined ? {} : { emailLinks: delivery }),
  };
}

function postTo(apps: readonly Hono[]): Post {
  return (path, value, replica = 0, headers = {}) =>
    Promise.resolve(
      present(apps[replica], 'apps[replica]').request(
        `https://auth.example/auth/${path}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(value),
        }
      )
    );
}

function mailedTokenFor(post: Post, inbox: EmailInboxEmulator): MailedToken {
  return async (email, extra = {}) => {
    const before = inbox.all().length;
    const res = await post('email/request', { email, ...extra });
    const mail = inbox.all()[before];
    if (res.status !== 202 || mail === undefined) {
      throw new Error(`No link was mailed to ${email} (${String(res.status)})`);
    }
    return mail.token;
  };
}

function signInFor(
  post: Post,
  mailedToken: MailedToken
): (email: string) => Promise<SessionJson> {
  return async (email) => {
    const res = await post('email/confirm', {
      token: await mailedToken(email),
    });
    if (res.status !== 200) {
      throw new Error(`${email} was not signed in (${String(res.status)})`);
    }
    return await sessionOf(res);
  };
}

export async function emailLinkFixture(options: FixtureOptions = {}) {
  const { clock } = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const { createId } = createHarnessIds(41);
  const db = await openDb(options.fabric ?? 'sqlite');
  const inbox = createEmailInboxEmulator({
    accepts: (email) => !email.endsWith('@unserved.example'),
  });
  const deps = authDepsFor({ options, db, clock, createId, inbox });
  const post = postTo([createAuthApp(deps), createAuthApp(deps)]);
  const mailedToken = mailedTokenFor(post, inbox);
  return {
    db,
    clock,
    deps,
    inbox,
    post,
    mailedToken,
    signIn: signInFor(post, mailedToken),
  };
}
