import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { isLive } from '@platform/sign-in-inhouse-server/idp-repository';
import { PendingLinkRepository } from '@platform/sign-in-inhouse-server/pending-link-repository';
import { reconcileIdpPostgres } from '@platform/sign-in-inhouse-server/reconcile-idp-postgres';
import { AUTH_PENDING_LINK_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

const SECRET = 'expiry-milliseconds-test-secret';
const MADE_AT = Date.UTC(2026, 0, 1) + 131;

test('a timestamp read back as a Date keeps its milliseconds', () => {
  const expiresAt = new Date(MADE_AT);
  expect(isLive(expiresAt, MADE_AT - 1)).toBe(true);
  expect(isLive(expiresAt, MADE_AT)).toBe(false);
  expect(isLive(expiresAt.toISOString(), MADE_AT - 1)).toBe(true);
});

// regression: sign-in-expiry-drops-milliseconds
test('a question asked at a part of a second lives its whole ten minutes on Postgres', async () => {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 3606 });
  try {
    await reconcileIdpPostgres(db);
    const { clock } = createHarnessClock({ startMs: MADE_AT });
    const { createId } = createHarnessIds(3606);
    const pending = new PendingLinkRepository(db, {
      clock,
      createId,
      secret: SECRET,
    });
    const token = await pending.create({
      targetUserId: createId(),
      identity: {
        provider: 'apple',
        providerUserId: 'apple-uma',
        email: 'uma@unverified.test',
        emailVerified: false,
        isPrivateEmail: false,
        name: null,
        picture: null,
        accessToken: null,
        refreshToken: null,
      },
    });
    clock.advance(AUTH_PENDING_LINK_TTL_MS - 131);
    expect(await pending.findByToken(token)).not.toBeNull();
    clock.advance(130);
    expect(await pending.findByToken(token)).not.toBeNull();
    clock.advance(1);
    expect(await pending.findByToken(token)).toBeNull();
  } finally {
    await db.disconnect();
  }
});
