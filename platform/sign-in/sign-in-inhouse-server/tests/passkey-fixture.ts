import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import type { CreateAuthAppDeps } from '@platform/sign-in-inhouse-server/create-auth-app-types';
import { fieldOf } from '@platform/sign-in-inhouse-server/json-record';
import type {
  PasskeyKeychainEmulator,
  PasskeyMischief,
} from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { createPasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import type {
  PasskeyCreationOptions,
  PasskeyRequestOptions,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import type { Hono } from 'hono';
import type { Statement } from './account-deletion-fixture';
import { noting } from './account-deletion-fixture';
import type { Fabric } from './email-link-fixture';
import { APP_ORIGIN, emailLinkFixture } from './email-link-fixture';

export const RP_ID = 'app.example';

type Headers = Record<string, string>;

export type Answer = {
  readonly status: number;
  readonly body: unknown;
  readonly error: unknown;
  readonly token: string;
  readonly userId: string;
  readonly recoveryCode: string;
};

function isOptions(
  value: unknown
): value is PasskeyCreationOptions & PasskeyRequestOptions {
  return typeof fieldOf(value, 'challenge') === 'string';
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function answerOf(res: Response): Promise<Answer> {
  const body: unknown = await res.json();
  return {
    status: res.status,
    body,
    error: fieldOf(body, 'error'),
    token: textOf(fieldOf(body, 'token')),
    userId: textOf(fieldOf(fieldOf(body, 'user'), 'id')),
    recoveryCode: textOf(fieldOf(body, 'recoveryCode')),
  };
}

export function bearer(token: string): Headers {
  return { authorization: `Bearer ${token}` };
}

type Send = (
  path: string,
  value: unknown,
  headers?: Headers
) => Promise<Answer>;

function sendTo(app: Hono): Send {
  return async (path, value, headers = {}) =>
    await answerOf(
      await app.request(`https://auth.example/auth/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(value),
      })
    );
}

function ceremonies(send: Send) {
  const ask = async (value: object, headers: Headers = {}) => {
    const { status, body } = await send('passkey/options', value, headers);
    if (status !== 200 || !isOptions(body))
      throw new Error(`no passkey options (${String(status)})`);
    return body;
  };
  const register = async (
    keychain: PasskeyKeychainEmulator,
    value: object = { purpose: 'create' },
    headers: Headers = {},
    mischief: PasskeyMischief = {}
  ): Promise<Answer> => {
    const asked = await ask(value, headers);
    const passkey = keychain.attest(asked, APP_ORIGIN, mischief);
    return await send('passkey/register', { passkey }, headers);
  };
  const signIn = async (
    keychain: PasskeyKeychainEmulator,
    mischief: PasskeyMischief = {}
  ): Promise<Answer> => {
    const asked = await ask({ purpose: 'sign-in' });
    const passkey = keychain.prove(asked, APP_ORIGIN, mischief);
    return await send('passkey/sign-in', { passkey });
  };
  return { ask, register, signIn };
}

const ROWS = {
  idp_users: sql<{ id: string }>`SELECT id FROM idp_users`,
  idp_sessions: sql<{ id: string }>`SELECT id FROM idp_sessions`,
  idp_passkeys: sql<{ id: string }>`SELECT id FROM idp_passkeys`,
  idp_accounts: sql<{ id: string }>`SELECT id FROM idp_accounts`,
};

function watching(db: SqlClient, statements: Statement[]): SqlClient {
  return {
    ...noting(db, statements),
    transaction: (fn, mode) =>
      db.transaction((tx) => fn(noting(tx, statements)), mode),
  };
}

type FixtureOptions = {
  readonly fabric?: Fabric;
  readonly counts?: boolean;
  readonly onUserChanged?: CreateAuthAppDeps['onUserChanged'];
};

export async function passkeyFixture(options: FixtureOptions = {}) {
  const { fabric, counts = false, onUserChanged } = options;
  const email = await emailLinkFixture({
    ...(fabric === undefined ? {} : { fabric }),
    ...(onUserChanged === undefined ? {} : { onUserChanged }),
  });
  const statements: Statement[] = [];
  const watched = watching(email.db, statements);
  const deps: CreateAuthAppDeps = {
    ...email.deps,
    getSql: () => watched,
    passkeys: { rpId: RP_ID, rpName: 'Example', origin: APP_ORIGIN },
  };
  const app = createAuthApp(deps);
  const send = sendTo(app);
  let seed = 100;
  return {
    deps,
    db: email.db,
    statements,
    clock: email.clock,
    signInWithEmail: email.signIn,
    newKeychain: (): PasskeyKeychainEmulator =>
      createPasskeyKeychainEmulator(createHarnessIds(seed++).createId, {
        counts,
      }),
    send,
    ...ceremonies(send),
    count: async (table: keyof typeof ROWS): Promise<number> =>
      (await email.db.query(ROWS[table])).length,
    sessionStatus: async (token: string): Promise<number> =>
      (
        await app.request('https://auth.example/auth/session', {
          headers: bearer(token),
        })
      ).status,
    [Symbol.asyncDispose]: () => email.db.disconnect(),
  };
}
