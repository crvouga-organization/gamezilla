import { expect, test } from 'bun:test';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@platform/sync-engine-shared/predicted-write';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import {
  closeEndedOpenSessionsMutation,
  closeStoppedOpenSessionsMutation,
} from '@product/spaces-shared/close-stopped-open-sessions-mutation';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';
import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';

const HOST = 'bd77dc60-49af-491b-91d4-21e8856ca939';
const GUEST = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';
const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';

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
  const statements: string[] = [];
  const pendingWrites: Array<() => Promise<void>> = [];
  const track = async <T>(
    sqlText: string,
    exec: () => Promise<T>
  ): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    statements.push(sqlText);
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
        return flushWrites().then(() => track(q.sql, () => db.query(q)));
      }
      const slot = createPredictedWriteSlot();
      pendingWrites.push(async () => {
        const rows = await track(q.sql, () => db.query(q));
        slot.real = rows;
        for (const follow of slot.follows) follow(rows);
        slot.resolveReady(rows);
      });
      return Promise.resolve(predictedWriteRows(slot));
    },
    run: (q) => {
      if (!isWriteSql(q.sql)) {
        return flushWrites().then(() => track(q.sql, () => db.run(q)));
      }
      pendingWrites.push(() =>
        track(q.sql, () => db.run(q)).then(() => undefined)
      );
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
  return { tx, flushWrites, waves: () => waves, statements };
}

async function runCoalescedClientWrite(
  db: SqlTx,
  actorId: string,
  work: (tx: SqlTx) => Promise<void>
): Promise<{ readonly waves: number; readonly statements: readonly string[] }> {
  const coalesced = createCoalescedTestTx(db);
  const env = {
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date('2026-12-19T00:00:01.000Z'),
    createId: () => 'local-space-id',
  };
  const scoped = attachRequestReadScope(coalesced.tx);
  let astLoaded = false;
  const wrapped = wrapMutationDbWithFallback(scoped, env, () => {
    astLoaded = true;
    return Promise.reject(new Error('unexpected AST fallback'));
  });
  await work(wrapped.tx);
  await coalesced.flushWrites();
  expect(astLoaded).toBe(false);
  return { waves: coalesced.waves(), statements: coalesced.statements };
}

test('client-side startSpace, joinSpace, leaveSpace, and stopSpace coalesce into at most 2 waves without LocalWriteReplay or outbox writes', async () => {
  const db = await openConformanceDb(SPACE_TABLES);
  await reconcileOutbox(db);
  const envFor = (actorId: string) => ({
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date('2026-12-19T00:00:01.000Z'),
    createId: () => 'local-space-id',
  });
  try {
    const started = await runCoalescedClientWrite(db, HOST, (tx) =>
      startSpaceMutation.run({ tx, env: envFor(HOST) }, { spaceId: SPACE })
    );
    expect(started.waves).toBeLessThanOrEqual(2);

    const joined = await runCoalescedClientWrite(db, GUEST, (tx) =>
      joinSpaceMutation.run({ tx, env: envFor(GUEST) }, { spaceId: SPACE })
    );
    expect(joined.waves).toBeLessThanOrEqual(2);

    const left = await runCoalescedClientWrite(db, GUEST, (tx) =>
      leaveSpaceMutation.run({ tx, env: envFor(GUEST) }, { spaceId: SPACE })
    );
    expect(left.waves).toBeLessThanOrEqual(2);

    const stopped = await runCoalescedClientWrite(db, HOST, (tx) =>
      stopSpaceMutation.run({ tx, env: envFor(HOST) }, { spaceId: SPACE })
    );
    expect(stopped.waves).toBeLessThanOrEqual(2);

    const outbox = await db.query(
      sql<{ id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('joinSpace still enforces private-space friendship restrictions', async () => {
  const db = await openConformanceDb(SPACE_TABLES);
  await reconcileOutbox(db);
  const envFor = (actorId: string) => ({
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date('2026-12-19T00:00:01.000Z'),
    createId: () => 'local-space-id',
  });
  try {
    await runCoalescedClientWrite(db, HOST, (tx) =>
      startSpaceMutation.run({ tx, env: envFor(HOST) }, { spaceId: SPACE })
    );
    await db.run(
      sql`UPDATE spaces SET visibility = ${'private'} WHERE id = ${SPACE}`
    );

    await expect(
      runCoalescedClientWrite(db, GUEST, (tx) =>
        joinSpaceMutation.run({ tx, env: envFor(GUEST) }, { spaceId: SPACE })
      )
    ).rejects.toThrow('Not allowed to join this space.');

    const [low, high] = HOST < GUEST ? [HOST, GUEST] : [GUEST, HOST];
    await db.run(sql`
      INSERT INTO friends_friendships (id, user_low, user_high)
      VALUES (${'fr-1'}, ${low}, ${high})
    `);
    await runCoalescedClientWrite(db, GUEST, (tx) =>
      joinSpaceMutation.run({ tx, env: envFor(GUEST) }, { spaceId: SPACE })
    );
  } finally {
    await db.disconnect();
  }
});

test('client-side addSpaceUser and removeSpaceUser coalesce into at most 2 waves without LocalWriteReplay or outbox writes', async () => {
  const db = await openConformanceDb([...SPACE_TABLES, ...PROFILE_TABLES]);
  await reconcileOutbox(db);
  const envFor = (actorId: string) => ({
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date('2026-12-19T00:00:01.000Z'),
    createId: () => 'local-space-id',
  });
  try {
    await runCoalescedClientWrite(db, HOST, (tx) =>
      startSpaceMutation.run({ tx, env: envFor(HOST) }, { spaceId: SPACE })
    );

    const added = await runCoalescedClientWrite(db, HOST, (tx) =>
      addSpaceUserMutation.run(
        { tx, env: envFor(HOST) },
        { spaceId: SPACE, userId: GUEST }
      )
    );
    expect(added.waves).toBeLessThanOrEqual(2);

    const removed = await runCoalescedClientWrite(db, HOST, (tx) =>
      removeSpaceUserMutation.run(
        { tx, env: envFor(HOST) },
        { spaceId: SPACE, userId: GUEST }
      )
    );
    expect(removed.waves).toBeLessThanOrEqual(2);

    const outbox = await db.query(
      sql<{ id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('closeStoppedOpenSessions and closeEndedOpenSessions are app-started and coalesce in at most 2 waves without LocalWriteReplay', async () => {
  expect(closeStoppedOpenSessionsMutation.startedByApp).toBe(true);
  expect(closeEndedOpenSessionsMutation.startedByApp).toBe(true);
  const db = await openConformanceDb([...SPACE_TABLES, ...PROFILE_TABLES]);
  await reconcileOutbox(db);
  const env = {
    actorId: HOST,
    deviceId: HOST,
    accountId: HOST,
    isAnon: false,
    now: () => new Date('2026-12-19T00:00:02.000Z'),
    createId: () => 'local-space-id',
  };
  try {
    await runCoalescedClientWrite(db, HOST, (tx) =>
      startSpaceMutation.run({ tx, env }, { spaceId: SPACE })
    );
    await db.run(sql`
      UPDATE spaces
      SET stopped_at = ${'2026-12-19T00:00:01.000Z'},
          ended_at = ${'2026-12-19T00:00:01.000Z'}
      WHERE id = ${SPACE}
    `);

    const closed = await runCoalescedClientWrite(db, HOST, (tx) =>
      closeStoppedOpenSessionsMutation.run(
        { tx, env: { ...env, coalescedLocalWrite: true } },
        {}
      )
    );
    expect(closed.waves).toBeLessThanOrEqual(2);

    const openSessions = await db.query(sql<{ id: string }>`
      SELECT id FROM spaces_open_sessions WHERE deleted_at IS NULL
    `);
    expect(openSessions).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test.each([
  [HOST, GUEST],
  [GUEST, HOST],
])(
  'an invitation and a direct join respect %s blocking %s',
  async (one, other) => {
    const db = await openConformanceDb([...SPACE_TABLES, ...PROFILE_TABLES]);
    const ctx = (id: string) => ({
      tx: db,
      env: {
        actorId: id,
        accountId: id,
        deviceId: id,
        isAnon: false,
        now: () => new Date(0),
        serverNow: () => new Date(0),
        createId: () => 'event',
      },
    });
    try {
      await db.run(
        sql`INSERT INTO spaces (id,host_id,host_account_id,host_member_id,visibility) VALUES (${SPACE},${HOST},${HOST},${HOST},'public')`
      );
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('x',${one},${other})`
      );
      await expect(
        addSpaceUserMutation.run(ctx(HOST), { spaceId: SPACE, userId: GUEST })
      ).rejects.toThrow('Permission denied: spaces:invite-user');
      await expect(
        joinSpaceMutation.run(ctx(GUEST), { spaceId: SPACE })
      ).rejects.toThrow('Not allowed to join this space.');
      expect(
        await db.query(
          sql<Record<string, unknown>>`SELECT id FROM spaces_users`
        )
      ).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);
