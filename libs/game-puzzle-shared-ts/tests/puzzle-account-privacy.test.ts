import { expect, test } from 'bun:test';
import { GAME_PLATFORM_NAMESPACE } from '@libs/game-matchmaking-shared-ts/durable-names';
import { PUZZLE_PRIVACY } from '@libs/game-puzzle-shared-ts/puzzle-account-privacy';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
