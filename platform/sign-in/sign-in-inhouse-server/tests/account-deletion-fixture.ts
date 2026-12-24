import type { HttpClient } from '@platform/http-client-shared/types';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { createAuthServerAdapter } from '@platform/sign-in-inhouse-server/create-auth-server-adapter';
import type { EmailInboxEmulator } from '@platform/sign-in-inhouse-server/email-inbox-emulator';
import { IdentityLinker } from '@platform/sign-in-inhouse-server/identity-linker';
import { googleEndpointsFor } from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import { fieldOf } from '@platform/sign-in-inhouse-server/json-record';
import { SYNTHETIC_MONITOR_CODE_PATH } from '@platform/sign-in-inhouse-shared/synthetic-monitor';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { Fabric } from './email-link-fixture';
import {
  CALLBACK_URL,
  emailLinkFixture,
  googleIdentity,
} from './email-link-fixture';

const GOOGLE = googleEndpointsFor('https://google.example');
const MONITOR_TOKEN = 'account-deletion-monitor-0123456789abcdef';

export type Statement = {
  readonly text: string;
  readonly values: readonly unknown[];
};

export type Person = {
  readonly userId: string;
  readonly email: string;
  readonly token: string;
};

type Web = {
  readonly post: (
    path: string,
    body: object,
    token?: string
  ) => Promise<unknown>;
  readonly visit: (path: string) => Promise<URLSearchParams>;
  readonly inbox: EmailInboxEmulator;
  readonly answers: unknown[];
};

type Stage = (
  web: Web,
  person: Person,
  given: string
) => Promise<string | null>;

export type Journey = {
  readonly what: string;
  readonly google: 'connected' | 'verified' | 'unverified';
  readonly stages: readonly Stage[];
};

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

const asksForTicket: Stage = async (web, _person, token) =>
  textOf(fieldOf(await web.post('/auth/link/ticket', {}, token), 'ticket'));

const launches =
  (parameter: 'linkTicket' | null): Stage =>
  async (web, _person, given) => {
    const query = new URLSearchParams({
      provider: 'google',
      callbackUrl: CALLBACK_URL,
      ...(parameter === null ? {} : { [parameter]: given }),
    });
    return (await web.visit(`/auth/oauth/launch?${query}`)).get('state');
  };

const returnsWith =
  (parameter: 'code' | 'link_required'): Stage =>
  async (web, _person, state) => {
    const query = new URLSearchParams({ state, code: 'from-google' });
    return (await web.visit(`/auth/callback/google?${query}`)).get(parameter);
  };

const exchanges: Stage = async (web, _person, code) =>
  textOf(fieldOf(await web.post('/auth/session', { code }), 'token'));

const asksForEmailLink =
  (parameter: 'pendingLink' | null): Stage =>
  async (web, { email }, given) => {
    await web.post('/auth/email/request', {
      email,
      ...(parameter === null ? {} : { [parameter]: given }),
    });
    return web.inbox.latest(email)?.token ?? null;
  };

const opensEmailLink: Stage = async (web, _person, token) =>
  textOf(fieldOf(await web.post('/auth/email/confirm', { token }), 'token'));

const continuesMonitoring: Stage = async (web, _person, continuationToken) => {
  const answer = await web.post(
    SYNTHETIC_MONITOR_CODE_PATH,
    { callbackUrl: CALLBACK_URL, continuationToken },
    MONITOR_TOKEN
  );
  const redirect = textOf(fieldOf(answer, 'redirectUrl'));
  return redirect === null ? null : new URL(redirect).searchParams.get('code');
};

export const SIGNING_IN_WITH_EMAIL: Journey = {
  what: 'signing in with an email link',
  google: 'verified',
  stages: [asksForEmailLink(null), opensEmailLink],
};

const SIGNING_IN_WITH_GOOGLE: Journey = {
  what: 'signing in with Google',
  google: 'connected',
  stages: [launches(null), returnsWith('code'), exchanges],
};

export const JOURNEYS: readonly Journey[] = [
  SIGNING_IN_WITH_EMAIL,
  SIGNING_IN_WITH_GOOGLE,
  {
    ...SIGNING_IN_WITH_GOOGLE,
    what: 'signing in with Google for the first time',
    google: 'verified',
  },
  {
    what: 'connecting Google',
    google: 'verified',
    stages: [
      asksForTicket,
      launches('linkTicket'),
      returnsWith('code'),
      exchanges,
    ],
  },
  {
    what: 'proving that Google belongs to the account',
    google: 'unverified',
    stages: [
      launches(null),
      returnsWith('link_required'),
      asksForEmailLink('pendingLink'),
      opensEmailLink,
    ],
  },
];

export const MONITORING: Journey = {
  what: 'monitoring again with the same account',
  google: 'verified',
  stages: [continuesMonitoring, exchanges],
};

async function travel(
  web: Web,
  journey: Journey,
  person: Person
): Promise<string | null> {
  let given: string | null = person.token;
  for (const stage of journey.stages) {
    given = await stage(web, person, given);
    if (given === null) return null;
  }
  return given;
}

export function noting(client: SqlClient, statements: Statement[]): SqlClient {
  const note = (query: Sql<unknown>) =>
    statements.push({
      text: query.sql.replaceAll(/\s+/g, ' ').trim(),
      values: query.values,
    });
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    transaction: (fn, mode) => client.transaction(fn, mode),
    query: (query) => {
      note(query);
      return client.query(query);
    },
    run: (query) => {
      note(query);
      return client.run(query);
    },
  };
}

function steppingClient(
  db: SqlClient,
  steps: Statement[][],
  beforeStep: () => Promise<void>
): SqlClient {
  const step = async <T>(work: (client: SqlClient) => Promise<T>) => {
    await beforeStep();
    const statements: Statement[] = [];
    steps.push(statements);
    return await work(noting(db, statements));
  };
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => step((client) => client.query(query)),
    run: (query) => step((client) => client.run(query)),
    transaction: (fn, mode) =>
      step((client) => {
        const statements = steps.at(-1) ?? [];
        return client.transaction((tx) => fn(noting(tx, statements)), mode);
      }),
  };
}

function redirectOf(answer: Response): URLSearchParams {
  const target =
    answer.headers.get('location') ??
    answer.headers.get('refresh')?.replace('0;url=', '');
  return target === undefined
    ? new URLSearchParams()
    : new URL(target).searchParams;
}

function webOf(
  app: ReturnType<typeof createAuthApp>,
  inbox: EmailInboxEmulator
): Web {
  const answers: unknown[] = [];
  return {
    inbox,
    answers,
    post: async (path, body, token) => {
      const answer = await app.request(`https://auth.example${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      });
      if (answer.status >= 500) throw new Error(`${path} broke down`);
      const said: unknown = await answer.json();
      answers.push(said);
      return said;
    },
    visit: async (path) =>
      redirectOf(await app.request(`https://auth.example${path}`)),
  };
}

function googleFor(profile: { email: string; verified: boolean }): HttpClient {
  return {
    fetch: (url) =>
      Promise.resolve(
        Response.json(
          String(url) === GOOGLE.tokenUrl
            ? { access_token: 'google-access' }
            : {
                sub: `google-${profile.email}`,
                email: profile.email,
                email_verified: profile.verified,
              }
        )
      ),
  };
}

async function tablesNaming(db: SqlClient, userId: string): Promise<string[]> {
  type Found = { found: string };
  const rows = await Promise.all([
    db.query(sql<Found>`
      SELECT ${'idp_users'} AS found FROM idp_users WHERE id = ${userId}
    `),
    db.query(sql<Found>`
      SELECT ${'idp_sessions'} AS found FROM idp_sessions
      WHERE user_id = ${userId}
    `),
    db.query(sql<Found>`
      SELECT ${'idp_accounts'} AS found FROM idp_accounts
      WHERE user_id = ${userId}
    `),
    db.query(sql<Found>`
      SELECT ${'idp_link_tickets'} AS found FROM idp_link_tickets
      WHERE user_id = ${userId}
    `),
    db.query(sql<Found>`
      SELECT ${'idp_pending_links'} AS found FROM idp_pending_links
      WHERE target_user_id = ${userId}
    `),
    db.query(sql<Found>`
      SELECT ${'idp_oauth_states'} AS found FROM idp_oauth_states
      WHERE user_id = ${userId} OR link_user_id = ${userId}
    `),
  ]);
  return rows.flat().map(({ found }) => found);
}

function appWithDeletion(
  {
    db,
    deps,
  }: Pick<Awaited<ReturnType<typeof emailLinkFixture>>, 'db' | 'deps'>,
  google: { email: string; verified: boolean }
) {
  const steps: Statement[][] = [];
  const deletion = { beforeStep: -1, userId: '' };
  const erases = createAuthServerAdapter(deps);
  const client = steppingClient(db, steps, async () => {
    if (steps.length !== deletion.beforeStep) return;
    await db.transaction((tx) => erases.deleteUser(deletion.userId, tx));
  });
  const app = createAuthApp({
    ...deps,
    getSql: () => client,
    http: googleFor(google),
    providers: {
      google: { clientId: 'app', clientSecret: 'secret', endpoints: GOOGLE },
    },
    syntheticMonitor: { token: MONITOR_TOKEN },
  });
  return { app, steps, deletion };
}

export async function deletionWorld(fabric: Fabric) {
  const fixture = await emailLinkFixture({ fabric });
  const { db, deps, inbox } = fixture;
  const google = { email: '', verified: true };
  const { app, steps, deletion } = appWithDeletion(fixture, google);
  const web = webOf(app, inbox);
  return {
    [Symbol.asyncDispose]: () => db.disconnect(),
    tablesNaming: (userId: string) => tablesNaming(db, userId),
    person: async (journey: Journey, name: string): Promise<Person> => {
      const email = `${name}@example.com`;
      const { token, user } = await fixture.signIn(email);
      google.email = email;
      google.verified = journey.google !== 'unverified';
      if (journey.google === 'connected')
        await db.transaction((tx) =>
          new IdentityLinker(tx, deps).link(
            user.id,
            googleIdentity(email, true)
          )
        );
      return { userId: user.id, email, token };
    },
    monitor: async (): Promise<Person> => {
      const opened = await web.post(
        SYNTHETIC_MONITOR_CODE_PATH,
        { callbackUrl: CALLBACK_URL },
        MONITOR_TOKEN
      );
      const redirect = new URL(textOf(fieldOf(opened, 'redirectUrl')) ?? '');
      const session = await web.post('/auth/session', {
        code: redirect.searchParams.get('code'),
      });
      return {
        userId: textOf(fieldOf(fieldOf(session, 'user'), 'id')) ?? '',
        email: '',
        token: textOf(fieldOf(opened, 'continuationToken')) ?? '',
      };
    },
    travels: async (journey: Journey, person: Person, beforeStep = -1) => {
      steps.length = 0;
      deletion.beforeStep = beforeStep;
      deletion.userId = person.userId;
      const token = await travel(web, journey, person);
      deletion.beforeStep = -1;
      return { token, steps: [...steps], said: web.answers.at(-1) };
    },
    getsBackIn: async (person: Person) => {
      google.verified = true;
      const withGoogle = await travel(web, SIGNING_IN_WITH_GOOGLE, person);
      const withEmail = await travel(web, SIGNING_IN_WITH_EMAIL, person);
      return { google: withGoogle !== null, email: withEmail !== null };
    },
  };
}
