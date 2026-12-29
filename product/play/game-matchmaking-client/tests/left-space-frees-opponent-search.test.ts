import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  canResumeSession,
  roomDenies,
  seatedGameSql,
} from '@product/game-matchmaking-client/use-unfinished-game';
import { newGameSession } from '@product/game-session-shared/game-session-state';

const AT = '2026-12-22T10:00:00.000Z';

async function gameInAlicesSpace() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(
    sql`CREATE TABLE chess_game_session_seats (id TEXT, owner_id TEXT, space_id TEXT, game_session_id TEXT, under_way INTEGER, updated_at TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE spaces (id TEXT, host_member_id TEXT, host_account_id TEXT, stopped_at TEXT, ended_at TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE spaces_users (space_id TEXT, user_id TEXT, joined INTEGER, deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO spaces VALUES ('s', 'alice', 'alice', NULL, NULL, NULL)`
  );
  await db.run(sql`INSERT INTO spaces_users VALUES ('s', 'bob', 1, NULL)`);
  for (const person of ['alice', 'bob'])
    await db.run(
      sql`INSERT INTO chess_game_session_seats VALUES (${person}, ${person}, 's', 'game', 1, ${AT}, NULL)`
    );
  return {
    db,
    unfinishedFor: async (person: string) =>
      (await db.query(seatedGameSql(person))).map((row) => row.space_id),
  };
}

test('people playing in a space still have that game to finish', async () => {
  const { unfinishedFor } = await gameInAlicesSpace();
  expect(await unfinishedFor('bob')).toEqual(['s']);
  expect(await unfinishedFor('alice')).toEqual(['s']);
});

// regression: left-space-blocks-finding-opponents
test('someone who left the space mid-game has no game to finish there', async () => {
  const { db, unfinishedFor } = await gameInAlicesSpace();
  await db.run(sql`UPDATE spaces_users SET joined = 0, deleted_at = ${AT}`);
  expect(await unfinishedFor('bob')).toEqual([]);
  expect(await unfinishedFor('alice')).toEqual(['s']);
  await db.run(sql`DELETE FROM spaces_users`);
  await db.run(sql`DELETE FROM spaces`);
  expect(await unfinishedFor('bob')).toEqual([]);
});

test('a lingering seat and membership cannot offer a stopped or missing space', async () => {
  const { db, unfinishedFor } = await gameInAlicesSpace();
  await db.run(sql`UPDATE spaces SET stopped_at = ${AT}`);
  expect(await unfinishedFor('alice')).toEqual([]);
  expect(await unfinishedFor('bob')).toEqual([]);
  await db.run(sql`DELETE FROM spaces`);
  expect(await unfinishedFor('bob')).toEqual([]);
});

test('only the current active game with the player seated can be resumed', () => {
  const game = newGameSession({
    id: 'game',
    creator: 'alice',
    position: 'start',
  });
  const active = { ...game, status: 'active' as const };
  const games = { current: active, history: [] };
  expect(canResumeSession(games, 'game', 'alice')).toBe(true);
  expect(canResumeSession(games, 'game', 'bob')).toBe(false);
  expect(canResumeSession(games, 'previous', 'alice')).toBe(false);
  expect(canResumeSession({ ...games, current: null }, 'game', 'alice')).toBe(
    false
  );
  expect(canResumeSession({ ...games, current: game }, 'game', 'alice')).toBe(
    false
  );
  expect(
    canResumeSession(
      { ...games, current: { ...active, status: 'completed' } },
      'game',
      'alice'
    )
  ).toBe(false);
});

// regression: other-device-not-offered-to-return
test('only a room that is connected and up to date can deny a saved seat', () => {
  const game = newGameSession({
    id: 'game',
    creator: 'alice',
    position: 'start',
  });
  const active = { ...game, status: 'active' as const };
  const denies = (
    room: { isConnected: boolean; isSynced: boolean },
    current: typeof active | null
  ) => roomDenies(room, { current, history: [] }, 'game', 'alice');
  const live = { isConnected: true, isSynced: true };
  expect(denies(live, active)).toBe(false);
  expect(denies(live, null)).toBe(true);
  expect(denies({ ...live, isSynced: false }, null)).toBe(false);
  expect(denies({ ...live, isConnected: false }, null)).toBe(false);
});
