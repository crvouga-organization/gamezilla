import { expect, test } from 'bun:test';
import { CONFLICT_RETRY_ATTEMPTS } from '@platform/sql-client-shared/conflict-retry';
import sql from '@platform/sql-shared/sql';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { provisioningHost } from './account-provisioning-conflict-fixture';

const conflict = Object.assign(
  new Error('could not serialize access due to concurrent update'),
  { code: '40001' }
);

// regression: concurrent-account-provisioning-conflict
test('a racing account upgrade reloads the winner instead of refusing authentication', async () => {
  const host = await provisioningHost([conflict], true);
  try {
    expect(await host.execute()).toBe(host.userId);
    expect(host.attempts()).toBe(2);
    expect(
      await host.db.query(
        sql<{ id: string; is_anon: number }>`SELECT id, is_anon FROM auth_users`
      )
    ).toEqual([{ id: host.userId, is_anon: 0 }]);
    expect(
      await host.db.query(
        sql<{ user_id: string }>`SELECT user_id FROM auth_external_accounts`
      )
    ).toEqual([{ user_id: host.userId }]);
    expect(
      await host.db.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
    ).toHaveLength(1);
  } finally {
    await host.db.disconnect();
  }
});

test.each([
  [
    'persistent contention',
    Array.from({ length: CONFLICT_RETRY_ATTEMPTS + 1 }, () => conflict),
    CONFLICT_RETRY_ATTEMPTS,
  ],
  ['an unknown connection failure', [new Error('connection lost')], 1],
])(
  '%s remains a failure without an unbounded retry',
  async (_name, failures, attempts) => {
    const host = await provisioningHost(failures);
    try {
      await expect(host.execute()).rejects.toBe(failures[0]);
      expect(host.attempts()).toBe(attempts);
      expect(
        await host.db.query(
          sql<{ is_anon: number }>`SELECT is_anon FROM auth_users`
        )
      ).toEqual([{ is_anon: 1 }]);
      expect(
        await host.db.query(
          sql<{ user_id: string }>`SELECT user_id FROM auth_external_accounts`
        )
      ).toEqual([]);
    } finally {
      await host.db.disconnect();
    }
  }
);

test('a device whose guest already became an account gets a new account for a different sign-in', async () => {
  const host = await provisioningHost([]);
  try {
    await host.db.run(
      sql<void>`UPDATE auth_users SET is_anon = ${false} WHERE id = ${host.userId}`
    );
    const accountId = await host.execute();
    expect(accountId).not.toBe(host.userId);
    expect(
      await host.db.query(
        sql<{ user_id: string }>`SELECT user_id FROM auth_external_accounts`
      )
    ).toEqual([{ user_id: accountId }]);
  } finally {
    await host.db.disconnect();
  }
});

test('claiming a sign-in that another account already holds reports that account without claiming it', async () => {
  const host = await provisioningHost([]);
  try {
    const repository = new ExternalAccountRepository(host.db);
    const claim = (userId: string) =>
      repository.claimExternalAccount({
        userId,
        provider: 'idp',
        externalId: 'idp-bob',
        now: () => 0,
        createId: () => 'f0f0f0f0-0000-4000-8000-000000000001',
      });
    expect(await claim(host.userId)).toEqual({
      ownerId: host.userId,
      claimed: true,
    });
    expect(await claim('9a0f3c52-5f0e-4d7a-9a51-5c0c2a6f1b11')).toEqual({
      ownerId: host.userId,
      claimed: false,
    });
  } finally {
    await host.db.disconnect();
  }
});

test('a monitor upgrading its guest marks the account synthetic', async () => {
  const host = await provisioningHost([]);
  try {
    expect(await host.execute({ synthetic: true })).toBe(host.userId);
    const [row] = await host.db.query(
      sql<{
        synthetic_at: string | null;
      }>`SELECT synthetic_at FROM auth_users WHERE id = ${host.userId}`
    );
    expect(row?.synthetic_at).not.toBeNull();
  } finally {
    await host.db.disconnect();
  }
});
