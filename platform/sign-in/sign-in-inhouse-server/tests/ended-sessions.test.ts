import { expect, test } from 'bun:test';
import type { CreateAuthAppDeps } from '@platform/sign-in-inhouse-server/create-auth-app-types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { APPLIED, danaAtApple } from './apple-notice-fixture';
import { emailLinkFixture, FABRICS } from './email-link-fixture';

type Told = { readonly userId: string; readonly sessionsLeft: number };

async function sessionsOf(tx: SqlTx, userId: string): Promise<number> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT id FROM idp_sessions WHERE user_id = ${userId}
  `);
  return rows.length;
}

function listener() {
  const told: Told[] = [];
  const onUserChanged: NonNullable<CreateAuthAppDeps['onUserChanged']> = async (
    userId,
    tx
  ) => {
    const sessionsLeft = await sessionsOf(tx, userId);
    return () => {
      told.push({ userId, sessionsLeft });
      return Promise.resolve();
    };
  };
  return { told, onUserChanged };
}

// regression: sessions-ended-by-apple-told-nobody
test.each(FABRICS)(
  'devices are told when Apple says a person stopped using it to sign in (%s)',
  async (fabric) => {
    const { told, onUserChanged } = listener();
    await using dana = await danaAtApple(fabric, onUserChanged);
    const userId = (await dana.method())?.userId ?? '';
    const event = { type: 'consent-revoked', event_time: dana.clock.now() };
    expect(await dana.arrives('stopped-1', event)).toEqual(APPLIED);
    expect(told).toEqual([{ userId, sessionsLeft: 0 }]);
    expect(await dana.method()).not.toBeNull();
  }
);

test.each(FABRICS)(
  'the other devices are told when somebody signs out everywhere (%s)',
  async (fabric) => {
    const { told, onUserChanged } = listener();
    const { db, post, signIn } = await emailLinkFixture({
      fabric,
      onUserChanged,
    });
    try {
      const { token, user } = await signIn('dana@example.test');
      await signIn('dana@example.test');
      expect(await sessionsOf(db, user.id)).toBe(2);
      told.length = 0;
      const answer = await post('sign-out-all', {}, 0, {
        authorization: `Bearer ${token}`,
      });
      expect(answer.status).toBe(200);
      expect(told).toEqual([{ userId: user.id, sessionsLeft: 0 }]);
    } finally {
      await db.disconnect();
    }
  }
);

test('signing out on one device tells the others nothing', async () => {
  const { told, onUserChanged } = listener();
  const { db, post, signIn } = await emailLinkFixture({ onUserChanged });
  try {
    const { token, user } = await signIn('dana@example.test');
    await signIn('dana@example.test');
    told.length = 0;
    await post('sign-out', {}, 0, { authorization: `Bearer ${token}` });
    expect(told).toEqual([]);
    expect(await sessionsOf(db, user.id)).toBe(1);
  } finally {
    await db.disconnect();
  }
});
