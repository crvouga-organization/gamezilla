import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { MATCH_HISTORY_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  dueSeatsNote,
  type NoteGameSessionSeats,
  noteGameSessionSeatsMutation,
  type SeatsTold,
} from '@product/game-session-app-module-shared/game-session-seats';
import { gameSessionSeatsQuery } from '@product/game-session-app-module-shared/game-session-seats-query';
import {
  finishedSessions,
  GAME_SESSION_SEATS_TABLES,
} from '@product/game-session-app-module-shared/tables';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOW = Date.parse('2027-01-05T12:00:00.000Z');
const RACE: GameRules = {
  id: 'race',
  recognizes: (position) => position === 'race',
  initial: () => 'race',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};
const RULES = createTurnGames([{ rules: RACE, capabilities: {} }]);

function between(
  id: string,
  opponent: string | null,
  status: GameSession['status']
): GameSession {
  return {
    ...newGameSession({ id, creator: 'alice', position: 'race' }),
    black:
      opponent === null
        ? { kind: 'bot', person: '' }
        : { kind: 'person', person: opponent },
    status,
    startedAt: NOW - 60_000,
    endedAt: status === 'completed' ? NOW : null,
    outcome: status === 'completed' ? 'white wins by finish' : '',
  };
}

const NOTHING: GameSessions = { current: null, history: [] };
const TOGETHER: GameSessions = {
  current: between('game', 'bob', 'active'),
  history: [],
};
const OVER: GameSessions = {
  current: between('game', 'bob', 'completed'),
  history: [],
};
const PLAYING = {
  gameSessionId: 'game',
  people: ['alice', 'bob'],
  underWay: true,
};

function unavailable(): never {
  throw new Error('a note only reads the space');
}

function envOf(
  actorId: string,
  nowMs: number,
  read: () => Promise<ReturnType<typeof GameSessionsAttr>>
): MutationEnv {
  const now = () => new Date(nowMs);
  return {
    actorId,
    deviceId: `${actorId}-phone`,
    accountId: null,
    isAnon: true,
    now,
    serverNow: now,
    createId: () => 'id',
    turnGames: RULES,
    rooms: {
      read,
      hasAuthority: unavailable,
      setAvailability: unavailable,
      send: unavailable,
      disconnect: unavailable,
      sendAndDisconnect: unavailable,
      eraseIdentity: unavailable,
    },
  };
}

type Db = Awaited<ReturnType<typeof openConformanceDb>>;

async function seatOf(db: Db, person: string): Promise<SeatsTold | null> {
  const [row] = await db.query(sql<{
    readonly game_session_id: string;
    readonly under_way: unknown;
    readonly updated_at: string;
  }>`SELECT game_session_id, under_way, updated_at FROM chess_game_session_seats
    WHERE owner_id = ${person}`);
  return row === undefined
    ? null
    : {
        gameSessionId: row.game_session_id,
        underWay: Boolean(row.under_way),
        toldAt: Date.parse(row.updated_at),
      };
}

async function playingIn(db: Db): Promise<readonly string[]> {
  const rows = await db.query(sql<{
    owner_id: string;
    game_session_id: string;
  }>`SELECT owner_id, game_session_id FROM chess_game_session_seats
    WHERE under_way = ${true} ORDER BY owner_id`);
  return rows.map((row) => `${row.owner_id}:${row.game_session_id}`);
}

async function keptIn(db: Db): Promise<readonly string[]> {
  const rows = await db.query(
    sql<{ id: string }>`SELECT id FROM game_finished_sessions ORDER BY id`
  );
  return rows.map((row) => row.id);
}

async function openSpace(first: GameSessions) {
  const db = await openConformanceDb([
    ...GAME_SESSION_SEATS_TABLES,
    finishedSessions,
    ...MATCH_HISTORY_TABLES,
  ]);
  let room = first;
  let nowMs = NOW;
  let roomReads = 0;
  const run = async (
    env: MutationEnv,
    note: Omit<NoteGameSessionSeats, 'spaceId'>
  ): Promise<void> => {
    await db.transaction(async (client) => {
      const { tx } = wrapMutationDb(client, env);
      await noteGameSessionSeatsMutation.run(
        { tx, env },
        { spaceId: 'space', ...note }
      );
    });
  };
  const onServer = (actorId: string): MutationEnv =>
    envOf(actorId, nowMs, async () => {
      roomReads += 1;
      return GameSessionsAttr(room);
    });
  return {
    db,
    tell: (actorId: string, note: Omit<NoteGameSessionSeats, 'spaceId'>) =>
      run(onServer(actorId), note),
    foretell: (
      actorId: string,
      note: Omit<NoteGameSessionSeats, 'spaceId'>
    ) => {
      const { serverNow: _, rooms: __, ...onDevice } = onServer(actorId);
      return run(onDevice, note);
    },
    become: (next: GameSessions, atMs = NOW): void => {
      room = next;
      nowMs = atMs;
    },
    playing: () => playingIn(db),
    kept: () => keptIn(db),
    roomReads: () => roomReads,
    dueFor: async (me: string) => {
      const due = dueSeatsNote({
        spaceId: 'space',
        games: room,
        me,
        told: await seatOf(db, me),
        watched: null,
        now: nowMs,
      });
      return due === null ? null : due.note;
    },
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('one person of a game for two seats both, once the room agrees', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', PLAYING);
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
  await space.tell('alice', PLAYING);
  for (const people of [[], ['bob']])
    await expect(
      space.tell('carol', { gameSessionId: 'game', people, underWay: false })
    ).rejects.toThrow(MutationError);
  expect(await space.playing()).toEqual(['alice:game', 'bob:game']);
});

test('a person notes their own seat without the room, and touches nobody else', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', PLAYING);
  const alone = { gameSessionId: 'alone', people: ['carol'] };
  await space.tell('carol', { ...alone, underWay: true });
  expect(await space.playing()).toEqual([
    'alice:game',
    'bob:game',
    'carol:alone',
  ]);
  await space.tell('carol', { ...alone, underWay: false });
  expect(await space.playing()).toEqual(['alice:game', 'bob:game']);
  expect(space.roomReads()).toBe(1);
});

test('one note at the end frees both, keeps the game, and leaves nothing more to tell', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', PLAYING);
  space.become(OVER);
  await space.tell('alice', { ...PLAYING, underWay: false });
  expect(await space.playing()).toEqual([]);
  expect(await space.kept()).toEqual(['space:game']);
  expect(await space.dueFor('alice')).toBeNull();
  expect(await space.dueFor('bob')).toBeNull();
});

test('a game nobody noted while it ran is told once by each who played, and kept once', async () => {
  await using space = await openSpace(OVER);
  for (const person of ['alice', 'bob']) {
    const note = await space.dueFor(person);
    if (note === null) throw new Error('a finished game waits to be kept');
    await space.tell(person, note);
    expect(await space.dueFor(person)).toBeNull();
  }
  expect(await space.kept()).toEqual(['space:game']);
  expect(await space.playing()).toEqual([]);
});

test('a game noted before the server kept finished games is told once more', async () => {
  await using space = await openSpace(TOGETHER);
  const before = Date.parse('2026-12-20T12:00:00.000Z');
  space.become(TOGETHER, before);
  await space.tell('alice', PLAYING);
  await space.db.run(
    sql`UPDATE chess_game_session_seats SET under_way = ${false}`
  );
  space.become(OVER);
  const note = await space.dueFor('alice');
  if (note === null) throw new Error('an old game waits to be kept');
  await space.tell('alice', note);
  expect(await space.kept()).toEqual(['space:game']);
  expect(await space.dueFor('alice')).toBeNull();
});

test('a late note about an earlier game leaves the seat in the next one', async () => {
  await using space = await openSpace(TOGETHER);
  await space.tell('alice', PLAYING);
  space.become({
    current: between('next', 'bob', 'active'),
    history: [between('game', 'bob', 'completed')],
  });
  await space.tell('bob', { ...PLAYING, gameSessionId: 'next' });
  await space.tell('alice', { ...PLAYING, underWay: false });
  expect(await space.playing()).toEqual(['alice:next', 'bob:next']);
  expect(await space.kept()).toEqual(['space:game']);
});

test('a game with a friend is kept before the seat moves on to a game against the computer', async () => {
  await using space = await openSpace({
    current: between('solo', null, 'active'),
    history: [between('game', 'bob', 'completed')],
  });
  const first = await space.dueFor('alice');
  expect(first).toMatchObject({ gameSessionId: 'game', underWay: false });
  if (first === null) throw new Error('the friend game waits to be kept');
  await space.tell('alice', first);
  expect(await space.dueFor('alice')).toEqual({
    spaceId: 'space',
    gameSessionId: 'solo',
    people: ['alice'],
    underWay: true,
  });
});

// regression: a-device-took-a-finished-game-for-kept-before-the-server
test('a device waits for the server before it takes a finished game for told', async () => {
  await using phone = await openSpace(OVER);
  const note = await phone.dueFor('alice');
  if (note === null) throw new Error('a finished game waits to be kept');
  await phone.foretell('alice', note);
  expect(await phone.dueFor('alice')).toEqual(note);
  await phone.tell('alice', note);
  expect(await phone.dueFor('alice')).toBeNull();
});

test('each optimistic seat belongs to the player whose list will echo it', async () => {
  await using phone = await openSpace(TOGETHER);
  await phone.foretell('alice', PLAYING);
  const { optimisticRowOwner } = gameSessionSeatsQuery;
  const seats = await phone.db.query(sql<{ id: string; owner_id: string }>`
    SELECT id, owner_id FROM chess_game_session_seats ORDER BY owner_id
  `);
  expect(seats.map((row) => row.owner_id)).toEqual(['alice', 'bob']);
  for (const row of seats)
    expect(optimisticRowOwner?.('chess_game_session_seats', row.id)).toBe(
      row.owner_id
    );
  for (const id of ['legacy', ':space', 'alice:', 'a:b:c'])
    expect(
      optimisticRowOwner?.('chess_game_session_seats', id)
    ).toBeUndefined();
  expect(optimisticRowOwner?.('other', 'alice:space')).toBeUndefined();
});

test('a device frees its own seat at once when the game is over', async () => {
  await using phone = await openSpace(TOGETHER);
  await phone.foretell('alice', PLAYING);
  expect(await phone.playing()).toEqual(['alice:game', 'bob:game']);
  await phone.foretell('alice', { ...PLAYING, underWay: false });
  expect(await phone.playing()).toEqual([]);
});

test('more finished games than one note keeps stay due until all are kept', async () => {
  const played = Array.from({ length: 23 }, (_, index) =>
    between(`game-${String(index).padStart(2, '0')}`, 'bob', 'completed')
  );
  await using space = await openSpace({ current: null, history: played });
  const notes: number[] = [];
  for (let round = 0; round < 3; round += 1) {
    const note = await space.dueFor('alice');
    if (note === null) break;
    await space.tell('alice', note);
    notes.push((await space.kept()).length);
  }
  expect(notes).toEqual([20, 23]);
});
