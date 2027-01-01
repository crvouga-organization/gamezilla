import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { registerMatchRoomConsumers } from '@product/game-session-server/multiplayer-room-server';
import {
  DAILY_GAME_ROW,
  testRooms,
  unreadSqlClient,
} from './match-room-fixture';

const OPENING = { ...DAILY_GAME_ROW, outcome: 'ongoing', revision: 0 };

test('news never begins a match room by itself, and only a final result is the last it hears', async () => {
  const told: unknown[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: async (_topic, _commandId, payload, options) => {
      told.push(options);
      return { ok: true, state: { [MATCH_GAME_KEY]: payload.payload } };
    },
  });
  const passOn = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!passOn) throw new Error('Missing room consumer');
  const news = [
    { outcome: 'ongoing', revision: 0 },
    { outcome: 'ongoing', revision: 1 },
    { outcome: 'white', revision: 2 },
    { outcome: 'draw', revision: 3 },
    { outcome: 'aborted', revision: 1 },
  ];
  for (const [eventId, change] of news.entries())
    await passOn(
      {
        db: {
          ...unreadSqlClient(),
          query: async <T>(statement: { readonly sql: string }) =>
            statement.sql.includes('chess_multiplayer_device_control')
              ? rowsOf<T>()
              : Promise.reject(new Error('reread')),
        },
        clock: { now: () => 0 },
        createId: () => 'unused',
        eventId: `event-${eventId}`,
      },
      { ...DAILY_GAME_ROW, ...change }
    );
  expect(told).toEqual([
    { isLast: false, mayBegin: false },
    { isLast: false, mayBegin: false },
    { isLast: true, mayBegin: false },
    { isLast: true, mayBegin: false },
    { isLast: true, mayBegin: false },
  ]);
});

test('news without an identity and news a room refuses are told again later', async () => {
  const accepted: RoomServiceReceipt = { ok: true, state: {} };
  const refused: RoomServiceReceipt = {
    ok: false,
    error: { type: ROOM_ERROR_TYPE.rateLimited },
  };
  const pass = async (
    eventId: string | undefined,
    receipt: RoomServiceReceipt
  ) => {
    const registry = new OutboxConsumerRegistry();
    registerMatchRoomConsumers(registry, {
      ...testRooms([]),
      send: async () => receipt,
    });
    await registry.get('chess.match-room-state')?.prepareAndBind?.(
      {
        db: unreadSqlClient(),
        clock: { now: () => 0 },
        createId: () => 'unused',
        ...(eventId === undefined ? {} : { eventId }),
      },
      DAILY_GAME_ROW
    );
  };
  await expect(pass(undefined, accepted)).rejects.toThrow(
    'Missing match publication identity'
  );
  await expect(pass('event', refused)).rejects.toThrow('matched room refused');
  await pass('event', accepted);
});

function areRows<T>(rows: readonly unknown[]): rows is T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

function rowsOf<T>(...rows: readonly unknown[]): T[] {
  if (!areRows<T>(rows)) throw new TypeError('fake rows');
  return rows;
}

async function tellEmptyRoom(
  saved: readonly Record<string, unknown>[],
  initial = false
) {
  const told: unknown[] = [];
  const reads = [...saved];
  let room: RoomState = {};
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: async (topic, _commandId, payload, options) => {
      if (!MultiplayerGameChanged.is(payload)) throw new Error('not a match');
      const { outcome } = payload.payload;
      told.push({ topic, outcome, ...options });
      const isFirst =
        options?.mayBegin === true && Object.keys(room).length === 0;
      if (isFirst || Object.keys(room).length > 0)
        room =
          options?.isLast === true ? {} : { [MATCH_GAME_KEY]: payload.payload };
      return { ok: true, state: room, ...(isFirst ? { isFirst } : {}) };
    },
  });
  const passOn = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!passOn) throw new Error('Missing room consumer');
  await passOn(
    {
      db: {
        ...unreadSqlClient(),
        query: async <T>(statement: { readonly sql: string }) => {
          const savedGame = reads.shift() ?? OPENING;
          if (!statement.sql.includes('chess_multiplayer_device_control'))
            return rowsOf<T>(savedGame);
          return savedGame['revision'] === 0 &&
            savedGame['outcome'] === 'ongoing'
            ? rowsOf<T>({
                owner_id: null,
                client_id: null,
                token_hash: null,
                epoch: null,
              })
            : rowsOf<T>();
        },
      },
      clock: { now: () => 0 },
      createId: () => 'unused',
      eventId: 'late',
    },
    initial ? { ...OPENING, initialPublication: true } : OPENING
  );
  return { told, room };
}

// regression: late-opening-news-reopens-ended-match-room
test('news of the opening begins an empty room only while its game is still at its opening', async () => {
  const topic = matchRoomTopic(OPENING.id);
  const asked = { topic, outcome: 'ongoing', isLast: false, mayBegin: false };
  const begins = { ...asked, mayBegin: true };
  const opened = await tellEmptyRoom([OPENING, OPENING]);
  expect(opened.told).toEqual([asked, begins]);
  expect(opened.room).not.toEqual({});
  for (const saved of [
    { ...OPENING, revision: 3 },
    { ...OPENING, revision: 5, outcome: 'white' },
  ]) {
    const late = await tellEmptyRoom([saved]);
    expect(late.told).toEqual([asked]);
    expect(late.room).toEqual({});
  }
});

test('a room begun just as its match ended is emptied again', async () => {
  const topic = matchRoomTopic(OPENING.id);
  const ended = { ...OPENING, revision: 2, outcome: 'white' };
  const { told, room } = await tellEmptyRoom([OPENING, ended, ended]);
  expect(told).toEqual([
    { topic, outcome: 'ongoing', isLast: false, mayBegin: false },
    { topic, outcome: 'ongoing', isLast: false, mayBegin: true },
    { topic, outcome: 'white', isLast: true },
  ]);
  expect(room).toEqual({});
});

test('only a current creation can seed directly and a concurrent finish still empties the room', async () => {
  const topic = matchRoomTopic(OPENING.id);
  const begins = { topic, outcome: 'ongoing', isLast: false, mayBegin: true };
  const ended = { ...OPENING, revision: 2, outcome: 'white' };
  const opened = await tellEmptyRoom([OPENING, OPENING], true);
  expect(opened.told).toEqual([begins]);
  expect(opened.room).toEqual({ [MATCH_GAME_KEY]: OPENING });
  for (const late of [ended, { ...OPENING, revision: 1 }]) {
    expect(await tellEmptyRoom([late], true)).toEqual({ told: [], room: {} });
  }
  const race = await tellEmptyRoom([OPENING, ended, ended], true);
  expect(race.told).toEqual([
    begins,
    { topic, outcome: 'white', isLast: true },
  ]);
  expect(race.room).toEqual({});
});
