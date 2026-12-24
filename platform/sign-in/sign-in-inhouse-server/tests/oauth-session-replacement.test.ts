import { expect, test } from 'bun:test';
import { IdpRepository } from '@platform/sign-in-inhouse-server/idp-repository';
import { PendingLinkRepository } from '@platform/sign-in-inhouse-server/pending-link-repository';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

const CALLBACK_URL = 'https://app.example/sso-callback';
const SECRET = 'oauth-session-replacement-test-secret';

async function openFixture() {
  const db = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await reconcileIdpSqlite(db);
  const { clock } = createHarnessClock();
  const { createId } = createHarnessIds(1);
  const repo = new IdpRepository(db, clock, createId, SECRET);
  const pendingLinks = new PendingLinkRepository(db, {
    clock,
    createId,
    secret: SECRET,
  });
  const userId = createId();
  await repo.insertUser({ id: userId, email: null, name: null, image: null });
  const first = await repo.createSession(userId);
  const second = await repo.createSession(userId);
  return { db, repo, pendingLinks, userId, first, second };
}

test('connecting Apple ends only the sign-in that authorized it', async () => {
  const { db, repo, userId, first, second } = await openFixture();
  try {
    const { ticket } = await repo.createLinkTicket({
      userId,
      sessionToken: first.token,
    });
    const link = await repo.consumeLinkTicket(ticket);
    if (link === null) throw new Error('Expected live link ticket');
    expect(link.userId).toBe(userId);
    const { state } = await repo.createOauthState({
      provider: 'apple',
      callbackUrl: CALLBACK_URL,
      intent: 'link',
      linkUserId: link.userId,
      pendingLinkId: link.sessionTokenHash,
    });
    const oauthState = await repo.findOauthStateByState(state);
    if (oauthState === null) throw new Error('Expected live OAuth state');
    expect((await repo.findSessionByToken(first.token))?.user.id).toBe(userId);

    const code = await repo.attachExchangeCode({
      stateId: oauthState.id,
      userId,
    });
    expect(await repo.consumeExchangeCode(code)).toBe(userId);
    expect(await repo.findSessionByToken(first.token)).toBeNull();
    expect((await repo.findSessionByToken(second.token))?.user.id).toBe(userId);
  } finally {
    await db.disconnect();
  }
});

test('exchanging a sign-in that confirms a pending link preserves both sign-ins', async () => {
  const { db, repo, pendingLinks, userId, first, second } = await openFixture();
  try {
    const pendingToken = await pendingLinks.create({
      targetUserId: userId,
      identity: {
        provider: 'apple',
        providerUserId: 'apple-user',
        email: null,
        emailVerified: false,
        isPrivateEmail: false,
        name: null,
        picture: null,
        accessToken: null,
        refreshToken: null,
      },
    });
    const pendingLink = await pendingLinks.findByToken(pendingToken);
    if (pendingLink === null) throw new Error('Expected live pending link');
    const { state } = await repo.createOauthState({
      provider: 'google',
      callbackUrl: CALLBACK_URL,
      intent: 'sign_in',
      linkUserId: null,
      pendingLinkId: pendingLink.id,
    });
    const oauthState = await repo.findOauthStateByState(state);
    if (oauthState === null) throw new Error('Expected live OAuth state');

    const code = await repo.attachExchangeCode({
      stateId: oauthState.id,
      userId,
    });
    expect(await repo.consumeExchangeCode(code)).toBe(userId);
    expect((await repo.findSessionByToken(first.token))?.user.id).toBe(userId);
    expect((await repo.findSessionByToken(second.token))?.user.id).toBe(userId);
  } finally {
    await db.disconnect();
  }
});
