import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { acceptFriendRequestMutation } from '@libs/friends-shared-ts/accept-friend-request-mutation';
import { blockUserMutation } from '@libs/friends-shared-ts/block-user-mutation';
import { cancelFriendRequestMutation } from '@libs/friends-shared-ts/cancel-friend-request-mutation';
import { declineFriendRequestMutation } from '@libs/friends-shared-ts/decline-friend-request-mutation';
import { removeFriendMutation } from '@libs/friends-shared-ts/remove-friend-mutation';
import { sendFriendRequestMutation } from '@libs/friends-shared-ts/send-friend-request-mutation';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { unblockUserMutation } from '@libs/friends-shared-ts/unblock-user-mutation';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';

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
