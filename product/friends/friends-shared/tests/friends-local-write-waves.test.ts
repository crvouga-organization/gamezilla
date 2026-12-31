import { expect, test } from 'bun:test';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@platform/sync-engine-shared/predicted-write';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import { cancelFriendRequestMutation } from '@product/friends-shared/cancel-friend-request-mutation';
import { declineFriendRequestMutation } from '@product/friends-shared/decline-friend-request-mutation';
import { removeFriendMutation } from '@product/friends-shared/remove-friend-mutation';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const CARA = '33333333-3333-4333-8333-333333333333';

function isWriteSql(text: string): boolean {
  const trimmed = text.trimStart();
  if (/^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)) return true;
  return (
    /^WITH\b/i.test(trimmed) &&
    /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)
  );
}

function createCoalescedTestTx(db: SqlTx) {
  let inFlight = 0;
  let waves = 0;
  const pendingWrites: Array<() => Promise<void>> = [];
  const track = async <T>(exec: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const flushWrites = async () => {
    const batch = pendingWrites.splice(0, pendingWrites.length);
    if (batch.length > 0) await Promise.all(batch.map((run) => run()));
  };
  const tx: SqlTx = {
    query: (q) => {
      if (!isWriteSql(q.sql)) {
        return flushWrites().then(() => track(() => db.query(q)));
      }
      const slot = createPredictedWriteSlot();
      pendingWrites.push(async () => {
        const rows = await track(() => db.query(q));
        slot.real = rows;
        for (const follow of slot.follows) follow(rows);
        slot.resolveReady(rows);
      });
      return Promise.resolve(predictedWriteRows(slot));
    },
    run: (q) => {
      if (!isWriteSql(q.sql)) {
        return flushWrites().then(() => track(() => db.run(q)));
      }
      pendingWrites.push(() => track(() => db.run(q)).then(() => undefined));
      return Promise.resolve({
        get changes(): number {
          throw new Error(`unexpected .changes read on: ${q.sql}`);
        },
        get lastInsertRowid(): number {
          throw new Error(`unexpected .lastInsertRowid read on: ${q.sql}`);
        },
      });
    },
  };
  return { tx, flushWrites, waves: () => waves };
}

function envFor(
  actorId: string,
  nowIso = '2026-12-20T00:00:01.000Z'
): MutationEnv {
  return {
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date(nowIso),
    createId: () => `id-${actorId}`,
  };
}

async function runCoalesced(
  db: SqlTx,
  env: MutationEnv,
  work: (tx: SqlTx) => Promise<void>
): Promise<number> {
  const coalesced = createCoalescedTestTx(db);
  const scoped = attachRequestReadScope(coalesced.tx);
  let astLoaded = false;
  const wrapped = wrapMutationDbWithFallback(scoped, env, () => {
    astLoaded = true;
    return Promise.reject(new Error('unexpected AST fallback'));
  });
  await work(wrapped.tx);
  await coalesced.flushWrites();
  expect(astLoaded).toBe(false);
  return coalesced.waves();
}

async function assertRequestLifecycleWaves(db: SqlTx): Promise<void> {
  const aliceEnv = envFor(ALICE);
  const bobEnv = envFor(BOB);
  const caraEnv = envFor(CARA);
  const check = async (
    env: MutationEnv,
    work: (tx: SqlTx) => Promise<void>
  ) => {
    expect(await runCoalesced(db, env, work)).toBeLessThanOrEqual(2);
  };
  await check(aliceEnv, (tx) =>
    sendFriendRequestMutation.run(
      { tx, env: aliceEnv },
      { requestId: 'req-1', toUserId: BOB }
    )
  );
  await check(bobEnv, (tx) =>
    acceptFriendRequestMutation.run({ tx, env: bobEnv }, { requestId: 'req-1' })
  );
  await check(aliceEnv, (tx) =>
    removeFriendMutation.run({ tx, env: aliceEnv }, { userId: BOB })
  );
  await check(aliceEnv, (tx) =>
    sendFriendRequestMutation.run(
      { tx, env: aliceEnv },
      { requestId: 'req-2', toUserId: CARA }
    )
  );
  await check(aliceEnv, (tx) =>
    cancelFriendRequestMutation.run(
      { tx, env: aliceEnv },
      { requestId: 'req-2' }
    )
  );
  await check(aliceEnv, (tx) =>
    sendFriendRequestMutation.run(
      { tx, env: aliceEnv },
      { requestId: 'req-3', toUserId: CARA }
    )
  );
  await check(caraEnv, (tx) =>
    declineFriendRequestMutation.run(
      { tx, env: caraEnv },
      { requestId: 'req-3' }
    )
  );
}

test('a repeated block tracks the row it revives before the local writes finish', async () => {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
  ]);
  const env = envFor(ALICE);
  try {
    const now = env.now().toISOString();
    await db.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at, deleted_at)
      VALUES ('original', ${ALICE}, ${BOB}, ${now}, ${now}, ${now})
    `);
    const batch = createCoalescedTestTx(db);
    const { tx, getCapture } = wrapMutationDbWithFallback(
      attachRequestReadScope(batch.tx),
      env,
      () => Promise.reject(new Error('unexpected AST fallback'))
    );
    await blockUserMutation.run({ tx, env }, { userId: BOB, blockId: 'retry' });
    const tracked = getCapture().ids['friends_blocks'];
    await batch.flushWrites();
    expect(
      getCapture().images['friends_blocks']?.map((row) => row['id'])
    ).toEqual(['original']);
    expect(tracked).toEqual(['original']);
    expect(batch.waves()).toBeLessThanOrEqual(2);
  } finally {
    await db.disconnect();
  }
});

test('client-side friend mutations coalesce into at most 2 waves without LocalWriteReplay or outbox writes', async () => {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
  ]);
  await reconcileOutbox(db);
  try {
    await assertRequestLifecycleWaves(db);
    const aliceEnv = envFor(ALICE);
    expect(
      await runCoalesced(db, aliceEnv, (tx) =>
        blockUserMutation.run(
          { tx, env: aliceEnv },
          { userId: BOB, blockId: 'block-1' }
        )
      )
    ).toBeLessThanOrEqual(2);
    expect(
      await runCoalesced(db, aliceEnv, (tx) =>
        unblockUserMutation.run({ tx, env: aliceEnv }, { userId: BOB })
      )
    ).toBeLessThanOrEqual(2);

    const outbox = await db.query(
      sql<{ readonly id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
