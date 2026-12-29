import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import { registerMatchRoomConsumers } from '@product/game-session-server/multiplayer-room-server';
import {
  DAILY_GAME_ROW,
  testRooms,
  unreadSqlClient,
} from './match-room-fixture';

test('only news from before the first move may begin a match room, and only a final result is the last it hears', async () => {
  const told: unknown[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: async (_topic, _commandId, _payload, options) => {
      told.push(options);
      return { ok: true, state: {} };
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
        db: unreadSqlClient(),
        clock: { now: () => 0 },
        createId: () => 'unused',
        eventId: `event-${eventId}`,
      },
      { ...DAILY_GAME_ROW, ...change }
    );
  expect(told).toEqual([
    { isLast: false, mayBegin: true },
    { isLast: false, mayBegin: false },
    { isLast: true, mayBegin: false },
    { isLast: true, mayBegin: false },
    { isLast: true, mayBegin: false },
  ]);
});

async function tellEmptyRoom(savedOutcome: string) {
  const told: unknown[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: async (topic, _commandId, payload, options) => {
      if (!MultiplayerGameChanged.is(payload)) throw new Error('not a match');
      const { outcome } = payload.payload;
      told.push({ topic, outcome, isLast: options?.isLast });
      return { ok: true, state: {}, isFirst: true };
    },
  });
  const passOn = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!passOn) throw new Error('Missing room consumer');
  const saved = { ...DAILY_GAME_ROW, revision: 2, outcome: savedOutcome };
  await passOn(
    {
      db: { ...unreadSqlClient(), query: async <T>() => rowsOf<T>(saved) },
      clock: { now: () => 0 },
      createId: () => 'unused',
      eventId: 'late',
    },
    DAILY_GAME_ROW
  );
  return told;
}

function areRows<T>(rows: readonly unknown[]): rows is T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

function rowsOf<T>(...rows: readonly unknown[]): T[] {
  if (!areRows<T>(rows)) throw new TypeError('fake rows');
  return rows;
}

test('a message that begins the room of a match which is over by now is followed by its end', async () => {
  const topic = 'chess-match:game-1';
  const old = { topic, outcome: 'ongoing', isLast: false };
  expect(await tellEmptyRoom('ongoing')).toEqual([old]);
  expect(await tellEmptyRoom('white')).toEqual([
    old,
    { topic, outcome: 'white', isLast: true },
  ]);
});
