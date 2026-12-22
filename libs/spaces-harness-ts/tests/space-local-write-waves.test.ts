import { expect, test } from 'bun:test';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { addSpaceUserMutation } from '@libs/spaces-shared-ts/add-space-user-mutation';
import {
  closeEndedOpenSessionsMutation,
  closeStoppedOpenSessionsMutation,
} from '@libs/spaces-shared-ts/close-stopped-open-sessions-mutation';
import { joinSpaceMutation } from '@libs/spaces-shared-ts/join-space-mutation';
import { leaveSpaceMutation } from '@libs/spaces-shared-ts/leave-space-mutation';
import { removeSpaceUserMutation } from '@libs/spaces-shared-ts/remove-space-user-mutation';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import { stopSpaceMutation } from '@libs/spaces-shared-ts/stop-space-mutation';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';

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
