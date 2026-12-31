import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { createPhone, type EngineOptions, settle } from './alices-phone';

const LONG_AGO = '2026-12-01T00:00:00.000Z';
const ME = 'user:alice';

const rooms = defineTable({
  domain: 'club',
  name: 'club_rooms',
  columns: { owner_id: 'text', title: 'text' },
});

const friends = defineTable({
  domain: 'club',
  name: 'club_friends',
  columns: { person_id: 'text', friend_id: 'text' },
});

const seats = defineTable({
  domain: 'club',
  name: 'club_seats',
  columns: { room_id: 'text', person_id: 'text' },
});

const notes = defineTable({
  domain: 'club',
  name: 'club_notes',
  columns: { body: 'text' },
});

const roomsISee = defineQuery({
  name: 'roomsISee',
  run: async ({ db, env }) => ({
    club_rooms: await db.query(sql<QueryRow>`
      WITH known AS (
        SELECT friend_id FROM club_friends
        WHERE person_id = ${env.actorId} AND deleted_at IS NULL
      )
      SELECT r.* FROM club_rooms AS r
      WHERE r.owner_id = ${env.actorId}
        OR r.owner_id IN (SELECT friend_id FROM known)
      ORDER BY r.id
    `),
  }),
});

const myFriends = defineQuery({
  name: 'myFriends',
  run: async ({ db, env }) => ({
    club_friends: await db.query(sql<QueryRow>`
      SELECT * FROM club_friends WHERE person_id = ${env.actorId} ORDER BY id
    `),
  }),
});

const seatsISee = defineQuery({
  name: 'seatsISee',
  bringsOthers: {
    club_seats: (seat, { actorId }) => seat['person_id'] === actorId,
  },
  run: async ({ db, env }) => ({
    club_seats: await db.query(sql<QueryRow>`
      SELECT s.* FROM club_seats AS mine
      JOIN club_seats AS s ON s.room_id = mine.room_id
      WHERE mine.person_id = ${env.actorId} ORDER BY s.id
    `),
  }),
});

const kept = (row: QueryRow): QueryRow => ({
  ...row,
  created_at: LONG_AGO,
  updated_at: LONG_AGO,
  deleted_at: null,
});

const roomOf = (person: string): QueryRow =>
  kept({ id: `room-of-${person}`, owner_id: person, title: 'Chess' });

const friendship = (friend: string): QueryRow =>
  kept({ id: `alice-${friend}`, person_id: 'alice', friend_id: friend });

const seatOf = (person: string): QueryRow =>
  kept({ id: `seat-of-${person}`, room_id: 'room-of-bob', person_id: person });

type Listener = (data: unknown) => void;

function liveConnection() {
  const listeners = new Map<string, Set<Listener>>();
  const pubsub: PubSub = {
    publish: async () => undefined,
    subscribe: (topic, listener) => {
      const heard = listeners.get(topic) ?? new Set();
      listeners.set(topic, heard.add(listener));
      return () => heard.delete(listener);
    },
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  return {
    pubsub,
    tell: (topic: string, message: object): void => {
      for (const listener of listeners.get(topic) ?? []) listener(message);
    },
  };
}

function clubServer() {
  const stored: Record<
    'club_rooms' | 'club_friends' | 'club_seats',
    QueryRow[]
  > = {
    club_rooms: [roomOf('alice'), roomOf('bob')],
    club_friends: [],
    club_seats: [seatOf('bob')],
  };
  const answers: Readonly<Record<string, () => Record<string, QueryRow[]>>> = {
    roomsISee: () => {
      const known = new Set<unknown>([
        'alice',
        ...stored.club_friends.map((row) => row['friend_id']),
      ]);
      return {
        club_rooms: stored.club_rooms.filter((row) =>
          known.has(row['owner_id'])
        ),
      };
    },
    myFriends: () => ({ club_friends: stored.club_friends }),
    seatsISee: () => {
      const mine = new Set(
        stored.club_seats
          .filter((seat) => seat['person_id'] === 'alice')
          .map((seat) => seat['room_id'])
      );
      return {
        club_seats: stored.club_seats.filter((seat) =>
          mine.has(seat['room_id'])
        ),
      };
    },
  };
  const asked: string[] = [];
  let checkpoint = 0;
  const postQueries: EngineOptions['postQueries'] = async (requests) => {
    checkpoint += 100;
    return requests.map(({ name, lastHash }) => {
      asked.push(name);
      const tables = answers[name]?.() ?? {};
      const hash = hashQueryTables(tables);
      return hash === lastHash
        ? { status: 'not_modified' }
        : { status: 'ok', checkpoint: String(checkpoint), hash, tables };
    });
  };
  return { stored, asked, postQueries, checkpoint: () => checkpoint };
}

const idsOf = (rows: readonly { readonly id: string }[]) =>
  rows.map(({ id }) => id);

const shownOn = (db: SqlClient) => ({
  roomsShown: async () =>
    idsOf(
      await db.query(sql<{ id: string }>`
        SELECT id FROM club_rooms WHERE deleted_at IS NULL ORDER BY id
      `)
    ),
  seatsShown: async () =>
    idsOf(
      await db.query(sql<{ id: string }>`
        SELECT id FROM club_seats WHERE deleted_at IS NULL ORDER BY id
      `)
    ),
});

const QUERIES = { roomsISee, myFriends, seatsISee };

const CLUB: Pick<
  EngineOptions,
  'localSchema' | 'mutationRegistry' | 'queryRegistry' | 'sessionQueries'
> = {
  localSchema: {
    domainSchema: registerTables([rooms, friends, seats, notes]),
    cacheTableNames: ['club_rooms', 'club_friends', 'club_seats', 'club_notes'],
  },
  mutationRegistry: {},
  queryRegistry: QUERIES,
  sessionQueries: [
    { name: 'roomsISee', params: {} },
    { name: 'myFriends', params: {} },
    { name: 'seatsISee', params: {} },
  ],
};

async function openPhone() {
  const { db, options } = await createPhone('2026-12-28T10:00:00.000Z');
  const { stored, asked, postQueries, checkpoint } = clubServer();
  const live = liveConnection();
  const engine = await createLocalSyncEngine({
    ...options,
    ...CLUB,
    postQueries,
    postMutations: async () => {
      throw new Error('nothing is saved here');
    },
    push: {
      queryRegistry: QUERIES,
      createPubSub: () => live.pubsub,
      getChannelsCtx: () => ({ actorId: 'alice' }),
      rowImageFanout: true,
      defaultEntryChannel: () => [ME],
    },
  });
  await engine.connect();
  await settle();
  let told = 0;
  return {
    asked,
    befriend: (friend: string): QueryRow => {
      const row = friendship(friend);
      stored.club_friends.push(row);
      return row;
    },
    sitDown: (person: string): QueryRow => {
      const row = seatOf(person);
      stored.club_seats.push(row);
      return row;
    },
    hear: async (tables: readonly string[], rows?: object) => {
      told += 1;
      live.tell(ME, {
        pushSeq: String(told),
        checkpoint: String(checkpoint() + told),
        tables,
        ...(rows === undefined ? {} : { rows }),
      });
      await settle();
    },
    ...shownOn(db),
    close: async () => {
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

describe('a message about a table that decides what a question may show', () => {
  // regression: a-new-friend-did-not-bring-their-spaces
  test('makes the question be asked again when the message brings the changed row along', async () => {
    const phone = await openPhone();
    expect(await phone.roomsShown()).toEqual(['room-of-alice']);

    await phone.hear(['club_notes']);
    await phone.hear(['club_friends'], {
      club_friends: [phone.befriend('bob')],
    });

    expect(await phone.roomsShown()).toEqual(['room-of-alice', 'room-of-bob']);
    await phone.close();
  });

  test('makes the question be asked again when the message names the table only', async () => {
    const phone = await openPhone();
    phone.befriend('bob');

    await phone.hear(['club_friends']);

    expect(await phone.roomsShown()).toEqual(['room-of-alice', 'room-of-bob']);
    await phone.close();
  });

  test('leaves questions alone that neither show nor look at the table', async () => {
    const phone = await openPhone();
    phone.asked.length = 0;

    await phone.hear(['club_notes']);

    expect(phone.asked).toEqual([]);
    await phone.close();
  });

  test('does not ask for rows again that the message brought along', async () => {
    const phone = await openPhone();
    await phone.hear(['club_rooms'], { club_rooms: [roomOf('alice')] });
    phone.asked.length = 0;

    await phone.hear(['club_rooms'], {
      club_rooms: [{ ...roomOf('alice'), title: 'Go' }],
    });

    expect(phone.asked).toEqual([]);
    await phone.close();
  });
});

describe('a row that makes other rows of its own table visible', () => {
  // regression: joining-a-space-by-link-did-not-show-who-is-there
  test('makes the question be asked again although the message brings the row along', async () => {
    const phone = await openPhone();
    expect(await phone.seatsShown()).toEqual([]);

    await phone.hear(['club_notes']);
    await phone.hear(['club_seats'], { club_seats: [phone.sitDown('alice')] });

    expect(await phone.seatsShown()).toEqual(['seat-of-alice', 'seat-of-bob']);
    await phone.close();
  });

  test('is told apart from a row that stands for itself', async () => {
    const phone = await openPhone();
    await phone.hear(['club_seats'], { club_seats: [phone.sitDown('alice')] });
    phone.asked.length = 0;

    await phone.hear(['club_seats'], { club_seats: [phone.sitDown('carol')] });

    expect(await phone.seatsShown()).toEqual([
      'seat-of-alice',
      'seat-of-bob',
      'seat-of-carol',
    ]);
    expect(phone.asked).toEqual([]);
    await phone.close();
  });
});
