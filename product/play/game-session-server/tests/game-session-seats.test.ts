import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  GAME_SESSION_SEATS_TABLES,
  type NoteGameSessionSeats,
  noteGameSessionSeatsMutation,
} from '@product/game-session-app-module-shared/game-session-seats';
import { gameSessionSeatsGuard } from '@product/game-session-server/game-session-seats-guard';
import {
  type GameSessions,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOW = Date.parse('2026-12-28T12:00:00.000Z');
const NOTHING: GameSessions = { current: null, history: [] };
const TOGETHER: GameSessions = {
  current: {
    ...newGameSession({ id: 'game', creator: 'alice', position: 'race' }),
    black: { kind: 'person', person: 'bob' },
    status: 'active',
  },
  history: [],
};

const serverNow = () => new Date(NOW);

function envOf(actorId: string): MutationEnv {
  return {
    actorId,
    deviceId: `${actorId}-phone`,
    accountId: null,
    isAnon: true,
    now: serverNow,
    serverNow,
    createId: () => 'id',
  };
}

async function openSpace(room: GameSessions) {
  const db = await openConformanceDb([...GAME_SESSION_SEATS_TABLES]);
  let roomReads = 0;
  const guard = gameSessionSeatsGuard({
    read: async () => {
      roomReads += 1;
      return GameSessionsAttr(room);
    },
  });
  const tell = async (
    actorId: string,
    note: Omit<NoteGameSessionSeats, 'spaceId'>
  ): Promise<void> => {
    const args = { spaceId: 'space', ...note };
    const { name } = noteGameSessionSeatsMutation;
    const env = envOf(actorId);
    await db.transaction(async (client) => {
      const { tx } = wrapMutationDb(client, env);
      await guard({ name, args, tx, env, serverNow });
      await noteGameSessionSeatsMutation.run({ tx, env }, args);
    });
  };
  const playing = async (): Promise<readonly string[]> =>
    (
      await db.query(sql<{ owner_id: string; game_session_id: string }>`
        SELECT owner_id, game_session_id FROM chess_game_session_seats
        WHERE under_way = ${true} ORDER BY owner_id`)
    ).map((row) => `${row.owner_id}:${row.game_session_id}`);
  return {
    tell,
    playing,
    roomReads: () => roomReads,
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('one person of a game for two seats both, once the room agrees', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', {
    gameSessionId: 'game',
    people: ['alice', 'bob'],
    underWay: true,
  });
  expect(await space.playing()).toEqual(['alice:game', 'bob:game']);
  expect(space.roomReads()).toBe(1);
});

test('nobody seats somebody else in a game the room does not have', async () => {
  await using space = await openSpace(NOTHING);
  for (const people of [['alice', 'bob'], ['bob']])
    await expect(
      space.tell('alice', { gameSessionId: 'made-up', people, underWay: true })
    ).rejects.toThrow(MutationError);
  expect(await space.playing()).toEqual([]);
});

test('nobody ends a game for others while the room still plays it', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', {
    gameSessionId: 'game',
    people: ['alice', 'bob'],
    underWay: true,
  });
  for (const people of [[], ['bob']])
    await expect(
      space.tell('carol', { gameSessionId: 'game', people, underWay: false })
    ).rejects.toThrow(MutationError);
  expect(await space.playing()).toEqual(['alice:game', 'bob:game']);
});

test('a person notes their own seat without the room, and touches nobody else', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', {
    gameSessionId: 'game',
    people: ['alice', 'bob'],
    underWay: true,
  });
  await space.tell('carol', {
    gameSessionId: 'alone',
    people: ['carol'],
    underWay: true,
  });
  expect(await space.playing()).toEqual([
    'alice:game',
    'bob:game',
    'carol:alone',
  ]);
  await space.tell('carol', {
    gameSessionId: 'alone',
    people: ['carol'],
    underWay: false,
  });
  expect(await space.playing()).toEqual(['alice:game', 'bob:game']);
  expect(space.roomReads()).toBe(1);
});
