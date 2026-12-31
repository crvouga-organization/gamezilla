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
    { outcome: 'ongoing', revision: 1 },
    { outcome: 'white', revision: 2 },
    { outcome: 'draw', revision: 3 },
    { outcome: 'aborted', revision: 1 },
  ];
  for (const [eventId, change] of news.entries())
    await passOn(
      {
        db: unreadSqlClient(),
        clock: { now: () => 0 },
        createId: () => 'unused',
        eventId: `event-${eventId}`,
      },
      { ...DAILY_GAME_ROW, ...change }
    );
  expect(told).toEqual([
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
  saved: readonly (Record<string, unknown> | undefined)[],
  initialRoom: RoomState = {}
) {
  const told: unknown[] = [];
  const reads = [...saved];
  let room: RoomState = initialRoom;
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
        query: async <T>() => {
          const row = reads.shift();
          return row === undefined ? [] : rowsOf<T>(row);
        },
      },
      clock: { now: () => 0 },
      createId: () => 'unused',
      eventId: 'late',
    },
    OPENING
  );
  return { told, room };
}

// regression: late-opening-news-reopens-ended-match-room
test('news of the opening sends one tell(true) only while its game is still at its opening', async () => {
  const topic = matchRoomTopic(OPENING.id);
  const begins = { topic, outcome: 'ongoing', isLast: false, mayBegin: true };
  const opened = await tellEmptyRoom([OPENING, OPENING]);
  expect(opened.told).toEqual([begins]);
  expect(opened.room).not.toEqual({});
  const updatedExisting = await tellEmptyRoom([OPENING], {
    [MATCH_GAME_KEY]: OPENING,
  });
  expect(updatedExisting.told).toEqual([begins]);
  for (const saved of [
    undefined,
    { ...OPENING, revision: 3 },
    { ...OPENING, revision: 5, outcome: 'white' },
  ]) {
    const late = await tellEmptyRoom([saved]);
    expect(late.told).toEqual([]);
    expect(late.room).toEqual({});
  }
});

test('a room begun just as its match ended is emptied again', async () => {
  const topic = matchRoomTopic(OPENING.id);
  const ended = { ...OPENING, revision: 2, outcome: 'white' };
  const { told, room } = await tellEmptyRoom([OPENING, ended]);
  expect(told).toEqual([
    { topic, outcome: 'ongoing', isLast: false, mayBegin: true },
    { topic, outcome: 'white', isLast: true },
  ]);
  expect(room).toEqual({});
});
