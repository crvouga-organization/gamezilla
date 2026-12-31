import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { SignInParts } from '@platform/sign-in-harness/sign-in-world';
import {
  SIGN_IN_TARGET,
  signInDefinition,
} from '@platform/sign-in-harness/system';
import type { Serve } from '@platform/sql-client-harness/server-trouble';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { Tampering } from './tampered-database';
import { tampered, withoutTransactions } from './tampered-database';

const DAY_MS = 24 * 60 * 60 * 1000;

const database = (...tamperings: readonly Tampering[]): SignInParts => ({
  database: (inner) => tampered(inner, tamperings),
});

const forgets = (...statements: readonly string[]): SignInParts =>
  database(...statements.map((on) => ({ on, skip: true })));

const aDayLater = (value: unknown): string =>
  new Date(Date.parse(String(value)) + DAY_MS).toISOString();

const signInsLastLonger = database({
  on: 'INSERT INTO idp_sessions (',
  then: (values) =>
    sql`UPDATE idp_sessions SET expires_at = ${aDayLater(values[5])} WHERE id = ${values[0]}`,
});

const linksLastLonger = database({
  on: 'INSERT INTO idp_email_links (',
  then: (values) =>
    sql`UPDATE idp_email_links SET expires_at = ${aDayLater(values[6])} WHERE id = ${values[0]}`,
});

const questionsLastLonger = database({
  on: 'INSERT INTO idp_pending_links (',
  then: (values) =>
    sql`UPDATE idp_pending_links SET expires_at = ${aDayLater(values[8])} WHERE id = ${values[0]}`,
});

const ONE_METHOD =
  'FROM idp_accounts WHERE provider = ? AND provider_user_id = ? AND deleted_at IS NULL';
const METHODS_OF_ONE =
  'FROM idp_accounts WHERE user_id = ? AND deleted_at IS NULL ORDER BY';
const METHODS_AT_EMAIL = 'FROM idp_accounts WHERE email = ?';

const letsStrangersIn = database({
  on: ONE_METHOD,
  rows: async <T extends Record<string, unknown>>(
    rows: T[],
    ask: (query: Sql<T>) => Promise<T[]>
  ) =>
    rows.length > 0
      ? rows
      : await ask(
          sql<T>`SELECT * FROM idp_accounts ORDER BY created_at, id LIMIT 1`
        ),
});

const believesUnverifiedEmail = database({
  on: METHODS_AT_EMAIL,
  rows: (rows) =>
    rows.map((row) => Object.assign({ ...row }, { email_verified: true })),
});

const movesMethods = database({
  on: 'UPDATE idp_accounts SET email = ?',
  then: (values) =>
    sql`UPDATE idp_accounts SET user_id = ${'somebody'}
      WHERE provider = ${values[9]} AND provider_user_id = ${values[10]}`,
});

const forgetsWhatIsConnected = database({
  on: METHODS_OF_ONE,
  rows: () => [],
});

const countsMethodsTwice = database({
  on: METHODS_OF_ONE,
  rows: (rows) => [...rows, ...rows],
});

const removesEveryMethod = database({
  on: 'DELETE FROM idp_accounts WHERE idp_accounts.user_id = ? AND',
  instead: ([user, provider]) =>
    sql`DELETE FROM idp_accounts
      WHERE idp_accounts.user_id = ${user} AND idp_accounts.provider <> ${provider}`,
});

const ENDS_ONE = 'DELETE FROM idp_sessions WHERE idp_sessions.token_hash = ?';

const endsOtherSignIns = database({
  on: ENDS_ONE,
  instead: ([hash]) =>
    sql`DELETE FROM idp_sessions WHERE idp_sessions.token_hash <> ${hash}`,
});

const linkStaysNew = database({
  on: 'UPDATE idp_email_links SET consumed_at = ?',
  then: (values) =>
    sql`UPDATE idp_email_links SET consumed_at = ${null} WHERE token_hash = ${values[2]}`,
});

const forgetsHandledNotices = database(
  { on: 'SELECT id FROM idp_provider_events', rows: () => [] },
  { on: 'INSERT INTO idp_provider_events', skip: true }
);

const LONG_AGO = '2020-01-01T00:00:00.000Z';

const bringsSignInsBack = database(
  {
    on: ENDS_ONE,
    instead: ([hash]) =>
      sql`UPDATE idp_sessions SET deleted_at = ${LONG_AGO} WHERE token_hash = ${hash}`,
  },
  {
    on: 'UPDATE idp_oauth_states SET exchange_code_hash = ?, updated_at',
    then: () =>
      sql`UPDATE idp_sessions SET deleted_at = ${null} WHERE deleted_at IS NOT NULL`,
  }
);

const changesRequest =
  (path: string, change: (body: string) => string) =>
  (serve: Serve): Serve =>
  (url, init) =>
    serve(
      url,
      url.endsWith(path) && typeof init?.body === 'string'
        ? { ...init, body: change(init.body) }
        : init
    );

const mailsSomebodyElse: SignInParts = {
  server: changesRequest('/auth/email/request', (body) =>
    body.replaceAll(/"email":"[^"]*"/g, '"email":"mallory@mail.test"')
  ),
};

const remembersWhoAsked: SignInParts = {
  server: (serve) => {
    const known = new Map<string, string>();
    return async (url, init) => {
      if (!url.endsWith('/auth/session')) return await serve(url, init);
      const who = JSON.stringify(init?.headers ?? null);
      const before = known.get(who);
      if (before !== undefined) return new Response(before);
      const answer = await serve(url, init);
      if (!answer.ok) return answer;
      const body = await answer.text();
      known.set(who, body);
      return new Response(body);
    };
  },
};

const callsTroubleACancellation: SignInParts = {
  server: (serve) => async (url, init) => {
    const answer = await serve(url, init);
    const place = answer.headers.get('location');
    if (place === null || !place.includes('provider_failed')) return answer;
    const headers = new Headers(answer.headers);
    headers.set('location', place.replace('provider_failed', 'cancelled'));
    return new Response(null, { status: answer.status, headers });
  },
};

const takesNobodyAfterAStop: SignInParts = {
  server: (serve) => {
    const state = { stopped: false };
    return async (url, init) => {
      if (state.stopped && /oauth\/launch|email\/request/.test(url))
        return new Response(null, { status: 503 });
      const answer = await serve(url, init);
      state.stopped ||= answer.status === 500;
      return answer;
    };
  },
};

const refusesASecondSignOut: SignInParts = {
  server: (serve) => {
    const seen = new Set<string>();
    return async (url, init) => {
      if (!url.endsWith('/auth/sign-out')) return await serve(url, init);
      const who = JSON.stringify(init?.headers ?? null);
      if (seen.has(who)) return new Response(null, { status: 503 });
      seen.add(who);
      return await serve(url, init);
    };
  },
};

const ENDS_ALL_OF_ONE =
  'DELETE FROM idp_sessions WHERE idp_sessions.user_id = ?';
type Control = readonly [name: string, claim: string, parts: SignInParts];

const defects = (...controls: readonly Control[]): readonly KnownDefect[] =>
  controls.map(([name, claim, parts]) => ({
    name,
    breaks: `sign-in.${claim}`,
    faulty: systemTarget(
      signInDefinition(`services/sign-in with ${name}`, parts)
    ),
    correct: SIGN_IN_TARGET,
  }));

export const METHOD_DEFECTS = defects(
  [
    'a lookup that finds somebody else',
    'only-proven-accounts-open',
    letsStrangersIn,
  ],
  [
    'trusting an unverified email address',
    'methods-join-with-proof',
    believesUnverifiedEmail,
  ],
  [
    'a refresh that writes the wrong owner',
    'method-keeps-its-account',
    movesMethods,
  ],
  [
    'removing every method but the one asked for',
    'methods-are-kept',
    removesEveryMethod,
  ],
  [
    'not looking at what is already connected',
    'one-method-per-provider',
    forgetsWhatIsConnected,
  ],
  ['counting each method twice', 'last-method-stays', countsMethodsTwice],
  [
    'a removal that is only acknowledged',
    'answers-follow-the-rules',
    forgets('DELETE FROM idp_accounts WHERE idp_accounts.user_id = ? AND'),
  ]
);

export const SERVER_DEFECTS = defects(
  [
    'a server without transactions',
    'accounts-are-whole',
    {
      database: withoutTransactions,
      actions: ['signIn', 'confirmPendingLink', 'linkProvider', 'serverStops'],
    },
  ],
  [
    'an answer about the account that is never asked for again',
    'device-shows-what-the-server-grants',
    remembersWhoAsked,
  ],
  [
    'a server that refuses to end a sign-in a second time',
    'sign-outs-arrive',
    {
      ...refusesASecondSignOut,
      actions: ['signIn', 'signOut', 'requestTrouble', 'appRestarts'],
    },
  ],
  [
    'a server that takes nobody after it was stopped once',
    'everyone-gets-back-in',
    takesNobodyAfterAStop,
  ]
);

export const SESSION_DEFECTS = defects(
  ['ended sign-ins that come back', 'ended-stays-ended', bringsSignInsBack],
  [
    'sign-ins that last a day longer',
    'lapses-after-thirty-days',
    { ...signInsLastLonger, actions: ['signIn', 'timePasses'] },
  ],
  [
    'ending every sign-in but the one asked for',
    'lasts-until-it-is-ended',
    endsOtherSignIns,
  ],
  [
    'a sign-out that is only acknowledged',
    'sign-out-is-never-forgotten',
    forgets(ENDS_ONE),
  ],
  [
    'signing out everywhere in name only',
    'everywhere-reaches-every-device',
    { ...forgets(ENDS_ALL_OF_ONE), actions: ['signIn', 'signOutEverywhere'] },
  ],
  [
    'connecting without ending the old sign-in',
    'connecting-shuts-out-a-stolen-sign-in',
    forgets(ENDS_ONE),
  ]
);

export const PROVIDER_DEFECTS = defects(
  [
    'ignoring what a person ends at Apple',
    'ending-at-apple-signs-out',
    forgets(ENDS_ALL_OF_ONE),
  ],
  [
    'handling a repeated notice again',
    'repeated-notice-changes-nothing',
    {
      ...forgetsHandledNotices,
      actions: [
        'signIn',
        'appleConsentRevoked',
        'appleAccountDeleted',
        'appleRepeats',
      ],
    },
  ],
  [
    'a change of mail forwarding that is only acknowledged',
    'forwarding-is-shown-as-set-at-apple',
    {
      ...forgets('UPDATE idp_accounts SET email_forwarding = ?'),
      actions: ['signIn', 'appleHoldsNotices', 'appleRelayForwarding'],
    },
  ],
  [
    'calling provider trouble a cancellation',
    'provider-trouble-fails-plainly',
    { ...callsTroubleACancellation, actions: ['signIn', 'setProviderFault'] },
  ]
);

export const LINK_DEFECTS = defects(
  [
    'a link that is never marked as used',
    'link-works-once',
    {
      ...linkStaysNew,
      actions: ['requestEmailLink', 'openEmailLinkNumber'],
    },
  ],
  [
    'a link that lasts a day longer',
    'link-lapses-after-ten-minutes',
    linksLastLonger,
  ],
  [
    'a question that lasts a day longer',
    'confirming-lapses-after-ten-minutes',
    {
      ...questionsLastLonger,
      actions: ['signIn', 'answersLater', 'confirmPendingLink'],
    },
  ],
  [
    'mail to another mailbox',
    'link-reaches-only-its-mailbox',
    mailsSomebodyElse,
  ]
);

const codeStaysGood = database({
  on: 'UPDATE idp_passkeys SET credential_id = ?',
  then: (values) =>
    sql`UPDATE idp_passkeys SET recovery_code_hash = ${values[7]} WHERE user_id = ${values[6]}`,
});

const passkeyOpensAnotherAccount: SignInParts = {
  database: (inner) => {
    const state = { proven: false };
    return tampered(inner, [
      {
        on: 'UPDATE idp_passkeys SET sign_count = ?',
        rows: (rows) => {
          state.proven = rows.length > 0;
          return rows;
        },
      },
      {
        on: 'INSERT INTO idp_sessions (',
        then: ([id, , , user]) => {
          const { proven } = state;
          state.proven = false;
          return proven
            ? sql`UPDATE idp_sessions SET user_id =
                (SELECT id FROM idp_users WHERE id <> ${user} ORDER BY id LIMIT 1)
                WHERE id = ${id}
                AND EXISTS (SELECT id FROM idp_users WHERE id <> ${user})`
            : sql`UPDATE idp_sessions SET user_id = ${user} WHERE id = ${id}`;
        },
      },
    ]);
  },
};

export const PASSKEY_DEFECTS = defects(
  [
    'a passkey that opens the account of somebody else',
    'only-proven-accounts-open',
    {
      ...passkeyOpensAnotherAccount,
      actions: ['createPasskeyAccount', 'signInWithPasskey'],
    },
  ],
  [
    'a recovery code that is never used up',
    'recovery-code-works-once',
    {
      ...codeStaysGood,
      actions: ['createPasskeyAccount', 'recoverWithCode'],
    },
  ],
  [
    'recovering without ending the other sign-ins',
    'recovering-shuts-out-every-device',
    {
      ...forgets(ENDS_ALL_OF_ONE),
      actions: ['createPasskeyAccount', 'recoverWithCode'],
    },
  ]
);

export const SIGN_IN_DEFECTS = [
  ...METHOD_DEFECTS,
  ...SERVER_DEFECTS,
  ...SESSION_DEFECTS,
  ...PROVIDER_DEFECTS,
  ...LINK_DEFECTS,
  ...PASSKEY_DEFECTS,
];
