import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { putRoomAway } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { MATCH_HISTORY_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { KEPT_SESSIONS_AT_ONCE } from '@product/game-session-app-module-shared/finished-sessions';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import { testRooms } from './match-room-fixture';

const NOW = Date.parse('2026-12-30T12:00:00.000Z');
const SPACE = 'river';
const RULES: GameRules = {
  id: 'race',
  recognizes: (position) => position === 'race:end',
  initial: () => 'race:end',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

function played(id: string, status: GameSession['status']): GameSession {
  return {
    ...newGameSession({
      id,
      creator: 'alice',
      position: 'race:end',
      sides: ['white', 'black'],
    }),
    white: { kind: 'person', person: 'alice' },
    black: { kind: 'person', person: 'bob' },
    status,
    startedAt: NOW - 60_000,
    endedAt: status === 'completed' ? NOW : null,
  };
}

function roomHolding(state: RoomState) {
  let now = state;
  const rooms: RoomServicePort = {
    ...testRooms([]),
    read: () => Promise.resolve(now),
    send: () => {
      const last = now;
      now = GameSessionsAttr({ current: null, history: [] });
      return Promise.resolve({ ok: true, state: last });
    },
  };
  return rooms;
}

type Change = 'left' | 'stopped' | 'ended';

async function keptAfter(
  change: Change,
  history: readonly GameSession[],
  isWiped = false
) {
  const state = GameSessionsAttr({ current: null, history: [...history] });
  const rooms = roomHolding(state);
  const objectStore = new ObjectStoreImplInMemory();
  const message = spaceRoomMembershipChanged({
    id: 'change',
    spaceId: SPACE,
    memberId: 'alice',
    change,
  });
  if (isWiped)
    await putRoomAway({
      rooms,
      files: objectStore,
      topic: spaceRoomTopic(SPACE),
      state,
      lastCommand: ['last', message],
    });
  const registry = new OutboxConsumerRegistry();
  const games = createTurnGames([{ rules: RULES, capabilities: {} }]);
  createGameSessionServer(rooms, games).registerOutbox?.(registry);
  const db = await openConformanceDb([
    finishedSessions,
    ...MATCH_HISTORY_TABLES,
  ]);
  try {
    const consumer = present(
      registry
        .consumersForType(message.type)
        .find(({ id }) => id === 'game-session.keep-finished-sessions'),
      'the server keeps finished games'
    );
    const result = await db.transaction((tx) =>
      consumer.handler(
        {
          tx,
          clock: { now: () => NOW },
          createId: () => 'created',
          objectStore,
        },
        message.payload
      )
    );
    const told = result?.notifyUserIds ?? [];
    const rows = await db.query(
      sql<{
        readonly id: string;
      }>`SELECT id FROM game_finished_sessions ORDER BY id`
    );
    return { told, kept: rows.map(({ id }) => id) };
  } finally {
    await db.disconnect();
  }
}

test.each([
  { room: 'still there', isWiped: false },
  { room: 'already put away', isWiped: true },
])(
  'a game that ended just before its space stopped is kept with the room $room',
  async ({ isWiped }) => {
    expect(
      await keptAfter('stopped', [played('won', 'completed')], isWiped)
    ).toEqual({ told: ['alice', 'bob'], kept: ['river:won'] });
  }
);

test('a space that stopped with a long history keeps every game', async () => {
  const history = Array.from({ length: KEPT_SESSIONS_AT_ONCE + 2 }, (_, nth) =>
    played(`game-${nth}`, 'completed')
  );
  expect((await keptAfter('ended', history)).kept).toHaveLength(history.length);
});

test('somebody leaving keeps nothing, and neither does a game nobody finished', async () => {
  const nothing = { told: [], kept: [] };
  expect(await keptAfter('left', [played('won', 'completed')])).toEqual(
    nothing
  );
  expect(await keptAfter('stopped', [played('open', 'active')])).toEqual(
    nothing
  );
});
