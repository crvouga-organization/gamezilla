import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import {
  topicMapCtxFromEnv,
  topicsFromWriteCapture,
} from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import {
  CONTENT_TOPIC_MAP,
  puzzleAuthorsLeftTopic,
  puzzleContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import { PUZZLE_PRIVACY } from '@product/game-puzzle-shared/puzzle-account-privacy';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

const importTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_load',
  columns: {
    cursor: 'text',
    finished_at: 'timestamp',
    status: 'text',
    requested_by: 'text',
  },
});

const ENV = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'phone',
  isAnon: false,
  now: () => new Date('2026-12-09T00:00:01.000Z'),
  createId: () => 'id-1',
};

const noRoom = (): Promise<never> =>
  Promise.reject(new Error('puzzle data has no room'));

const NO_ROOMS: RoomServicePort = {
  read: noRoom,
  hasAuthority: noRoom,
  setAvailability: noRoom,
  send: noRoom,
  disconnect: noRoom,
  sendAndDisconnect: noRoom,
  eraseIdentity: noRoom,
};

async function openImports() {
  const db = await openConformanceDb([...PUZZLE_TABLES, importTable]);
  await db.run(sql`INSERT INTO chess_puzzle_load (id, cursor, status, requested_by) VALUES
    (${'running'}, ${'openings.csv'}, ${'adding'}, ${'alice'}),
    (${'done'}, ${'endgames.csv'}, ${'ready'}, ${'alice'}),
    (${'foreign'}, ${'tactics.csv'}, ${'adding'}, ${'bob'})`);
  return db;
}

test('the copy of personal data names the puzzle files the person imported', async () => {
  const db = await openImports();
  try {
    const copy = await PUZZLE_PRIVACY.snapshot({ tx: db, env: ENV }, NO_ROOMS);
    expect(copy).toMatchObject({
      puzzle_imports: [
        { filename: 'openings.csv', status: 'adding', finished_at: null },
        { filename: 'endgames.csv', status: 'ready', finished_at: null },
      ],
    });
  } finally {
    await db.disconnect();
  }
});

test('a deleted account leaves no name in its imports, and a running one stops', async () => {
  const db = await openImports();
  try {
    await PUZZLE_PRIVACY.erase({ tx: db, env: ENV }, NO_ROOMS);
    expect(
      await db.query(
        sql<
          Record<string, unknown>
        >`SELECT id, cursor, status, requested_by FROM chess_puzzle_load ORDER BY id`
      )
    ).toEqual([
      { id: 'done', cursor: null, status: 'ready', requested_by: null },
      {
        id: 'foreign',
        cursor: 'tactics.csv',
        status: 'adding',
        requested_by: 'bob',
      },
      { id: 'running', cursor: null, status: 'stopped', requested_by: null },
    ]);
  } finally {
    await db.disconnect();
  }
});

async function toldWhenAliceLeaves(leaves: 'withdraw' | 'erase') {
  const db = await openImports();
  try {
    await db.run(sql`INSERT INTO puzzle_content_revisions (id, owner_id, title) VALUES
      (${'of-alice'}, ${'alice'}, ${'Across the river'}),
      (${'of-bob'}, ${'bob'}, ${'Under the bridge'})`);
    if (leaves === 'erase') await PUZZLE_PRIVACY.withdraw({ tx: db, env: ENV });
    const capture = await db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, ENV);
      await PUZZLE_PRIVACY[leaves]({ tx: wrapped.tx, env: ENV }, NO_ROOMS);
      return wrapped.getCapture();
    });
    return await topicsFromWriteCapture({
      topicMap: CONTENT_TOPIC_MAP,
      capture,
      ctx: topicMapCtxFromEnv(ENV),
    });
  } finally {
    await db.disconnect();
  }
}

test.each(['withdraw', 'erase'] as const)(
  'everybody who plays puzzles hears that an author left (%s)',
  async (leaves) => {
    expect(await toldWhenAliceLeaves(leaves)).toEqual(
      expect.arrayContaining([puzzleAuthorsLeftTopic, puzzleContentTopic])
    );
  }
);
