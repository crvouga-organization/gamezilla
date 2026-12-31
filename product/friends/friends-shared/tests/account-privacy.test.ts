import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { FRIENDS_PRIVACY } from '@product/friends-shared/account-privacy';
import {
  ALICE,
  BOB,
  CARA,
  NOW,
  openFriendsTestDb,
  serverEnv,
} from './friends-mutation-test.fixture';

test('the friends privacy contribution declares its tables and immediate withdrawal', () => {
  expect(FRIENDS_PRIVACY.name).toBe('friends and requests');
  expect(FRIENDS_PRIVACY.tables).toEqual([
    'friends_reports',
    'friends_requests',
    'friends_friendships',
    'friends_blocks',
  ]);
  expect(FRIENDS_PRIVACY.withdrawalStatus).toBe('immediate');
});

test('withdrawal closes incoming and outgoing requests and erasure removes their personal data', async () => {
  const db = await openFriendsTestDb();
  try {
    await db.run(sql`
      INSERT INTO friends_requests (id, from_user_id, to_user_id, status, message, created_at, updated_at) VALUES
        ('incoming', ${BOB}, ${ALICE}, 'pending', 'hello', ${NOW}, ${NOW}),
        ('outgoing', ${ALICE}, ${CARA}, 'pending', 'hi', ${NOW}, ${NOW}),
        ('other', ${BOB}, ${CARA}, 'pending', 'unrelated', ${NOW}, ${NOW})
    `);
    const ctx = { tx: db, env: serverEnv(ALICE) };
    const snapshot = await FRIENDS_PRIVACY.snapshot(ctx);
    expect(snapshot.requests.map((row) => row['message']).sort()).toEqual([
      'hello',
      'hi',
    ]);
    await FRIENDS_PRIVACY.withdraw(ctx);
    expect((await FRIENDS_PRIVACY.snapshot(ctx)).requests).toEqual([]);
    await FRIENDS_PRIVACY.erase(ctx);
    const rows = await db.query(sql<{
      from_user_id: string | null;
      to_user_id: string | null;
      status: string;
      message: string | null;
    }>`
      SELECT from_user_id, to_user_id, status, message FROM friends_requests ORDER BY id
    `);
    const erased = {
      from_user_id: null,
      to_user_id: null,
      status: 'account_deleted',
      message: null,
    };
    expect(rows).toEqual([
      erased,
      {
        from_user_id: BOB,
        to_user_id: CARA,
        status: 'pending',
        message: 'unrelated',
      },
      erased,
    ]);
  } finally {
    await db.disconnect();
  }
});
