import { expect, test } from 'bun:test';
import {
  completeGameLesson,
  type GameLessonCompletionRow,
  lessonCompletions,
  lessonCompletionTopic,
  myLessonCompletions,
  resetGameLessonProgress,
} from '@libs/game-session-sub-shared-ts/lesson-completions';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { bootMigratedHarnessSqlite } from '@pkgs/sql-client-root-harness-ts/boot-harness-sqlite';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';

async function openCompletionStore() {
  const { handle } = await bootMigratedHarnessSqlite({
    store: new ObjectStoreImplInMemory(),
    seedKey: 'lesson-completions-test',
    fingerprintSource: 'lesson-completions-v1',
    migrate: async ({ sqlClient }) => {
      await reconcileSqliteSchema(
        sqlClient,
        registerTables([lessonCompletions])
      );
    },
  });
  return handle;
}

type CompletionStore = Awaited<ReturnType<typeof openCompletionStore>>;

function tickingNow() {
  let time = Date.parse('2026-12-05T12:00:00.000Z');
  return () => new Date((time += 1000));
}

function completionEnv(actorId: string, now: () => Date) {
  return {
    actorId,
    deviceId: actorId,
    accountId: null,
    isAnon: false,
    now,
    createId: () => `${actorId}:lesson`,
  };
}

function lessonDb(handle: CompletionStore) {
  return {
    query: (statement: Sql<unknown>) =>
      handle.sqlClient.query(retypeSql<Record<string, unknown>>(statement)),
  };
}

function lessonTx(handle: CompletionStore) {
  return handle.sqlClient;
}

async function finishLesson(
  handle: CompletionStore,
  env: ReturnType<typeof completionEnv>,
  game: string,
  lesson: string
) {
  await completeGameLesson.run({ env, tx: lessonTx(handle) }, { game, lesson });
}

function completionPairs(rows: readonly Record<string, unknown>[]): string[] {
  return rows.map((row) => {
    const game = row['game_id'];
    const lesson = row['lesson_id'];
    if (typeof game !== 'string' || typeof lesson !== 'string')
      throw new Error('lesson completion is missing its game or lesson');
    return `${game}:${lesson}`;
  });
}

async function savedLessons(
  handle: CompletionStore,
  now: () => Date,
  actorId: string
) {
  const result = await myLessonCompletions.run(
    { env: completionEnv(actorId, now), db: lessonDb(handle) },
    {}
  );
  return result['game_lesson_completions'] ?? [];
}

async function recordSampleCompletions(
  handle: CompletionStore,
  now: () => Date
) {
  const alice = completionEnv('alice', now);
  const bob = completionEnv('bob', now);
  await finishLesson(handle, alice, 'chess', 'advance-a-pawn');
  await finishLesson(handle, alice, 'chess', 'fork-two-pieces');
  await finishLesson(handle, bob, 'hearts', 'dump-the-queen');
  await finishLesson(handle, alice, 'chess', 'advance-a-pawn');
}

async function expectOwnersStaySeparate(
  handle: CompletionStore,
  now: () => Date
) {
  const aliceRows = await savedLessons(handle, now, 'alice');
  expect(completionPairs(aliceRows).sort()).toEqual([
    'chess:advance-a-pawn',
    'chess:fork-two-pieces',
  ]);
  expect(
    aliceRows.every(
      (row) => row['owner_id'] === 'alice' && row['deleted_at'] === null
    )
  ).toBe(true);
  const bobRows = await savedLessons(handle, now, 'bob');
  expect(completionPairs(bobRows)).toEqual(['hearts:dump-the-queen']);
}

async function activeLessons(handle: CompletionStore, ownerId: string) {
  return handle.sqlClient.query<GameLessonCompletionRow>(
    sql`SELECT * FROM game_lesson_completions WHERE owner_id = ${ownerId} AND deleted_at IS NULL`
  );
}

async function expectEraseThenRestore(
  handle: CompletionStore,
  now: () => Date
) {
  await handle.sqlClient.run(
    sql`UPDATE game_lesson_completions SET deleted_at = ${'2026-12-05T12:05:00.000Z'} WHERE owner_id = ${'alice'} AND deleted_at IS NULL`
  );
  expect(await activeLessons(handle, 'alice')).toHaveLength(0);
  await finishLesson(
    handle,
    completionEnv('alice', now),
    'chess',
    'advance-a-pawn'
  );
  expect(
    (await activeLessons(handle, 'alice')).map((row) => row.lesson_id)
  ).toEqual(['advance-a-pawn']);
}

test('lesson completions are tracked per user, survive idempotent retries, and restore cleanly after privacy erasure', async () => {
  const handle = await openCompletionStore();
  const now = tickingNow();
  try {
    await recordSampleCompletions(handle, now);
    await expectOwnersStaySeparate(handle, now);
    await expectEraseThenRestore(handle, now);
    expect(
      lessonCompletionTopic.topics(
        { owner_id: 'alice' },
        {
          actorId: 'bob',
          deviceId: 'bob',
          accountId: null,
          isAnon: false,
        }
      )
    ).toEqual(['user:alice']);
  } finally {
    await handle.stop();
  }
});

test('resetGameLessonProgress clears only the caller and game, is idempotent, and allows re-completing lessons', async () => {
  const handle = await openCompletionStore();
  const now = tickingNow();
  const alice = completionEnv('alice', now);
  const bob = completionEnv('bob', now);
  try {
    await finishLesson(handle, alice, 'chess', 'advance-a-pawn');
    await finishLesson(handle, alice, 'chess', 'fork-two-pieces');
    await finishLesson(handle, alice, 'hearts', 'dump-the-queen');
    await finishLesson(handle, bob, 'chess', 'advance-a-pawn');

    await resetGameLessonProgress.run(
      { env: alice, tx: lessonTx(handle) },
      { game: 'chess' }
    );
    await resetGameLessonProgress.run(
      { env: alice, tx: lessonTx(handle) },
      { game: 'chess' }
    );

    expect(completionPairs(await activeLessons(handle, 'alice'))).toEqual([
      'hearts:dump-the-queen',
    ]);
    expect(completionPairs(await activeLessons(handle, 'bob'))).toEqual([
      'chess:advance-a-pawn',
    ]);

    await finishLesson(handle, alice, 'chess', 'advance-a-pawn');
    expect(
      completionPairs(await activeLessons(handle, 'alice')).sort()
    ).toEqual(['chess:advance-a-pawn', 'hearts:dump-the-queen']);
  } finally {
    await handle.stop();
  }
});

function createCoalescedLessonTx(handle: CompletionStore) {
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
  const coalesced: SqlTx = {
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      if (/^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(query.sql.trimStart())) {
        const slot = createPredictedWriteSlot();
        pendingWrites.push(async () => {
          slot.posted = true;
          const rows = await handle.sqlClient.query(query);
          slot.real = rows;
          for (const follow of slot.follows) follow(rows);
          slot.resolveReady(rows);
        });
        return Promise.resolve(predictedWriteRows<T>(slot));
      }
      return track(() => handle.sqlClient.query(query));
    },
    run: (query) => track(() => handle.sqlClient.run(query)),
  };
  return {
    tx: attachRequestReadScope(coalesced),
    waves: () => waves,
    flush: async () => {
      if (pendingWrites.length === 0) return;
      await track(async () => {
        for (const write of pendingWrites) await write();
      });
    },
  };
}

test('resetGameLessonProgress coalesces into at most 2 waves without LocalWriteReplay on client', async () => {
  const handle = await openCompletionStore();
  const now = tickingNow();
  const alice = { ...completionEnv('alice', now), coalescedLocalWrite: true };
  try {
    await finishLesson(handle, alice, 'chess', 'advance-a-pawn');
    await finishLesson(handle, alice, 'chess', 'fork-two-pieces');
    await finishLesson(handle, alice, 'hearts', 'dump-the-queen');
    const coalesced = createCoalescedLessonTx(handle);
    const wrapped = wrapMutationDbWithFallback(coalesced.tx, alice, () => {
      throw new Error(
        'AST fallback must not run during coalesced lesson reset'
      );
    });
    await resetGameLessonProgress.run(
      { env: alice, tx: wrapped.tx },
      { game: 'chess' }
    );
    await coalesced.flush();
    expect(coalesced.waves()).toBeLessThanOrEqual(2);
    expect(completionPairs(await activeLessons(handle, 'alice'))).toEqual([
      'hearts:dump-the-queen',
    ]);
  } finally {
    await handle.stop();
  }
});
