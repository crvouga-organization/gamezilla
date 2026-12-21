import { expect, test } from 'bun:test';
import { UserObservatory } from '@libs/observatory-server-ts/user-observatory';
import { OBSERVATORY_PRIVACY } from '@libs/observatory-shared-ts/account-privacy';
import { OBSERVATORY_TABLES } from '@libs/observatory-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { observatoryFixture } from './observatory-fixture';

type RoomsArg = Parameters<typeof OBSERVATORY_PRIVACY.snapshot>[1];

const NO_ROOMS: RoomsArg = {
  read: async () => {
    throw new Error('unused');
  },
  setAvailability: async () => {
    throw new Error('unused');
  },
  hasAuthority: async () => {
    throw new Error('unused');
  },
  send: async () => {
    throw new Error('unused');
  },
  disconnect: async () => {
    throw new Error('unused');
  },
  sendAndDisconnect: async () => {
    throw new Error('unused');
  },
  eraseIdentity: async () => {
    throw new Error('unused');
  },
};

function readPrivacySnapshot(raw: unknown): {
  readonly sessions: readonly unknown[];
  readonly watches: readonly unknown[];
} {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    !('sessions' in raw) ||
    !('watches' in raw) ||
    !Array.isArray(raw.sessions) ||
    !Array.isArray(raw.watches)
  ) {
    throw new Error('Expected observatory privacy snapshot arrays');
  }
  return { sessions: raw.sessions, watches: raw.watches };
}

async function setupObservatoryPrivacy() {
  const f = await observatoryFixture();
  const realDb = SqlClientImplBunSqlite.open(':memory:');
  await realDb.connect();
  await reconcileSqliteSchema(realDb, registerTables([...OBSERVATORY_TABLES]));
  const live = new UserObservatory(realDb, f.ports);
  const alice = { accountId: 'acc-alice', deviceId: 'dev-alice' };
  const bob = { accountId: 'acc-bob', deviceId: 'dev-bob' };
  await live.heartbeat(alice, {
    place: 'spaces',
    activity: 'browsing',
    game: null,
  });
  await live.heartbeat(bob, {
    place: 'spaces',
    activity: 'browsing',
    game: null,
  });
  const nowIso = new Date(f.ports.clock.now()).toISOString();
  const untilIso = new Date(f.ports.clock.now() + 60_000).toISOString();
  await realDb.run(sql`
    INSERT INTO population_live_watches (id, created_at, updated_at, account_id, device_id, watched_until)
    VALUES (${'watch-alice'}, ${nowIso}, ${nowIso}, ${alice.accountId}, ${alice.deviceId}, ${untilIso})
  `);
  const ctx = {
    tx: realDb,
    env: {
      actorId: alice.accountId,
      accountId: alice.accountId,
      deviceId: alice.deviceId,
      isAnon: false,
      now: () => new Date(f.ports.clock.now()),
      createId: f.createId,
    },
  };
  return { f, realDb, alice, bob, ctx };
}

test('OBSERVATORY_PRIVACY snapshots, withdraws, and erases live sessions and watches for the account', async () => {
  const { f, realDb, alice, bob, ctx } = await setupObservatoryPrivacy();
  try {
    const snap = readPrivacySnapshot(
      await OBSERVATORY_PRIVACY.snapshot(ctx, NO_ROOMS)
    );
    expect(snap.sessions).toHaveLength(1);
    expect(snap.watches).toHaveLength(1);

    await OBSERVATORY_PRIVACY.withdraw(ctx);
    const afterWithdraw = readPrivacySnapshot(
      await OBSERVATORY_PRIVACY.snapshot(ctx, NO_ROOMS)
    );
    expect(afterWithdraw.sessions).toHaveLength(0);
    expect(afterWithdraw.watches).toHaveLength(0);

    await OBSERVATORY_PRIVACY.erase(ctx, NO_ROOMS);
    expect(
      await realDb.query(
        sql<{
          id: string;
        }>`SELECT id FROM population_live_sessions WHERE account_id = ${alice.accountId}`
      )
    ).toEqual([]);
    expect(
      await realDb.query(
        sql<{
          id: string;
        }>`SELECT id FROM population_live_watches WHERE account_id = ${alice.accountId}`
      )
    ).toEqual([]);
    expect(
      await realDb.query(
        sql<{
          id: string;
        }>`SELECT id FROM population_live_sessions WHERE account_id = ${bob.accountId}`
      )
    ).toHaveLength(1);
  } finally {
    await realDb.disconnect();
    await f.db.disconnect();
  }
});
