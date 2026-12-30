import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { IdpRepository } from '@platform/sign-in-inhouse-server/idp-repository';
import { oauthCallbackResponse } from '@platform/sign-in-inhouse-server/oauth-callback-response';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { GOOGLE_PRODUCTION_ENDPOINTS } from '@platform/sign-in-inhouse-shared/identity-providers';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

const HANDOFF_SECRET = 'handoff-test-secret-0123456789abcdef';
const HANDOFF_CALLBACK_URL = 'http://127.0.0.1:5428/sso-callback';

function handoffApp(
  db: SqlClientImplEmulatesSqlite,
  clock: ReturnType<typeof createHarnessClock>['clock'],
  createId: ReturnType<typeof createHarnessIds>['createId']
) {
  return createAuthApp({
    getSql: () => db,
    clock,
    createId,
    secret: HANDOFF_SECRET,
    baseURL: 'http://127.0.0.1:53434',
    trustedOrigins: ['http://127.0.0.1:5428'],
    providers: {
      google: {
        clientId: 'handoff-client',
        clientSecret: 'handoff-secret',
        endpoints: GOOGLE_PRODUCTION_ENDPOINTS,
      },
    },
    http: {
      fetch: () =>
        Promise.reject(new Error('A refusal needs no provider exchange')),
    },
  });
}

async function crossOriginReturnLoadsDocumentFirst(): Promise<void> {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 41 });
  await reconcileIdpSqlite(db);
  const { clock } = createHarnessClock();
  const { createId } = createHarnessIds(41);
  const state = await new IdpRepository(
    db,
    clock,
    createId,
    HANDOFF_SECRET
  ).createOauthState({
    provider: 'google',
    callbackUrl: HANDOFF_CALLBACK_URL,
    intent: 'sign_in',
    linkUserId: null,
    pendingLinkId: null,
  });
  const app = handoffApp(db, clock, createId);
  try {
    const response = await app.request(
      'http://127.0.0.1:53434/auth/callback/google',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          state: state.state,
          error: 'access_denied',
        }),
      }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('refresh')).toBe(
      `0;url=${HANDOFF_CALLBACK_URL}?error=cancelled`
    );
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toContain(
      "form-action 'none'"
    );
    expect(await response.text()).toContain('Return to the app');
  } finally {
    await db.disconnect();
  }
}

// regression: oauth-form-action-blocks-client-callback
test(
  'the cross-origin OAuth return loads a document before navigating to the local app',
  crossOriginReturnLoadsDocumentFirst
);

// regression: oauth-form-action-blocks-client-callback
test('a successful cross-origin code handoff is isolated and its fallback link is escaped', async () => {
  const target = new URL(
    'http://127.0.0.1:5428/sso-callback?code=accepted-code&next=%22%3E%3Cscript%3E'
  );
  const response = oauthCallbackResponse(
    target,
    'http://127.0.0.1:53434/api/auth/callback/google'
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('refresh')).toBe(`0;url=${target.href}`);
  expect(response.headers.get('location')).toBeNull();
  const html = await response.text();
  expect(html).not.toContain('<script>');
  expect(html).toContain('&amp;next=');
});

test('same-origin and native callbacks retain their direct handoff', () => {
  for (const href of [
    'http://127.0.0.1:53434/sso-callback?code=accepted-code',
    'app:///sso-callback?code=accepted-code',
  ]) {
    const response = oauthCallbackResponse(
      new URL(href),
      'http://127.0.0.1:53434/api/auth/callback/google'
    );
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(href);
    expect(response.headers.get('cache-control')).toBe('no-store');
  }
});

test('replaying OAuth callback with a completed state rejects instead of re-minting an exchange code', async () => {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 42 });
  await reconcileIdpSqlite(db);
  const { clock } = createHarnessClock();
  const { createId } = createHarnessIds(42);
  const repo = new IdpRepository(db, clock, createId, HANDOFF_SECRET);
  const userId = createId();
  await repo.insertUser({ id: userId, email: null, name: null, image: null });
  const { state } = await repo.createOauthState({
    provider: 'google',
    callbackUrl: HANDOFF_CALLBACK_URL,
    intent: 'sign_in',
    linkUserId: null,
    pendingLinkId: null,
  });
  const stored = await repo.findOauthStateByState(state);
  if (stored === null) throw new Error('expected oauth state');
  await repo.attachExchangeCode({ stateId: stored.id, userId });
  const app = handoffApp(db, clock, createId);
  try {
    for (const url of [
      `http://127.0.0.1:53434/auth/callback/google?state=${encodeURIComponent(state)}`,
      `http://127.0.0.1:53434/auth/callback/google?state=${encodeURIComponent(state)}&code=replayed-code`,
    ]) {
      const replay = await app.request(url);
      expect(replay.status).toBe(400);
      expect(await replay.json()).toEqual({ error: 'invalid_state' });
    }
  } finally {
    await db.disconnect();
  }
});
