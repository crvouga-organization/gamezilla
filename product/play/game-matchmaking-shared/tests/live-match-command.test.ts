import { expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { runLiveMatchCommand } from '@product/game-matchmaking-shared/live-match-command';
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
  MATCH_ROOM_BEHIND,
} from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  matchRoomModule,
  SeedMatchRoom,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  readMatchSeatControls,
  SeatControlChanged,
} from '@product/game-matchmaking-shared/simulation-execution';
import { hasForwardRoomProgress } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';

const ONGOING: MultiplayerGame = {
  id: 'game-live-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'open:2',
  pgn: '1. e4 e5',
  revision: 2,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 299_000,
  black_ms: 298_000,
  clock_at_ms: 1_000,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

const RESIGN = { kind: 'resign', actorId: 'bob' } as const;

type SentCall = {
  readonly id: string;
  readonly isSeed: boolean;
  readonly isLast: boolean;
  readonly mayBegin: boolean | undefined;
};

function makeRecordingRooms(
  onSend: (call: SentCall) => ReturnType<RoomServicePort['send']>
): { readonly rooms: RoomServicePort; readonly sent: SentCall[] } {
  const sent: SentCall[] = [];
  const rooms: RoomServicePort = {
    read: async () => ({}),
    hasAuthority: async () => true,
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
    send: (_topic, id, payload, options) => {
      const call: SentCall = {
        id,
        isSeed: MultiplayerGameChanged.is(payload),
        isLast: options?.isLast === true,
        mayBegin: options?.mayBegin,
      };
      sent.push(call);
      return onSend(call);
    },
  };
  return { rooms, sent };
}

test('dispatches live decisions in one DO call without seeding', async () => {
  const ended: MultiplayerGame = {
    ...ONGOING,
    outcome: 'white',
    reason: 'resignation',
    turn: '',
  };
  let dbReads = 0;
  const { rooms, sent } = makeRecordingRooms(async () => ({
    ok: true,
    state: { [MATCH_GAME_KEY]: ended },
  }));
  const result = await runLiveMatchCommand(
    {
      rooms,
      games: {
        byId: async () => {
          dbReads += 1;
          return ONGOING;
        },
      },
    },
    ONGOING,
    RESIGN,
    'req-1'
  );
  expect(result).toMatchObject({ outcome: 'white', reason: 'resignation' });
  expect(dbReads).toBe(0);
  expect(sent).toEqual([
    {
      id: `match-command:${JSON.stringify(['bob', 'req-1'])}`,
      isSeed: false,
      isLast: false,
      mayBegin: undefined,
    },
  ]);
});

test('seeds and retries once when an ongoing match room is empty', async () => {
  let seeded = false;
  const ended: MultiplayerGame = {
    ...ONGOING,
    outcome: 'white',
    reason: 'resignation',
    turn: '',
  };
  const { rooms, sent } = makeRecordingRooms(async (call) => {
    if (call.isSeed) {
      seeded = true;
      return { ok: true, state: { [MATCH_GAME_KEY]: ONGOING } };
    }
    if (!seeded) {
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          code: MATCH_NOT_IN_ROOM,
          reason: 'this game is unavailable',
        },
      };
    }
    return { ok: true, state: { [MATCH_GAME_KEY]: ended } };
  });
  const result = await runLiveMatchCommand(
    { rooms, games: { byId: async () => ONGOING } },
    ONGOING,
    RESIGN,
    'req-cold'
  );
  expect(result).toMatchObject({ outcome: 'white', reason: 'resignation' });
  expect(sent).toHaveLength(3);
  expect(sent[1]).toEqual({
    id: `match:${ONGOING.id}:initial`,
    isSeed: true,
    isLast: false,
    mayBegin: true,
  });
});

test('does not seed an ended match when the room is empty', async () => {
  const ended: MultiplayerGame = {
    ...ONGOING,
    outcome: 'black',
    reason: 'checkmate',
    turn: '',
  };
  const { rooms, sent } = makeRecordingRooms(async () => ({
    ok: false,
    error: {
      type: ROOM_ERROR_TYPE.conflict,
      code: MATCH_NOT_IN_ROOM,
      reason: 'this game is unavailable',
    },
  }));
  const result = await runLiveMatchCommand(
    { rooms, games: { byId: async () => ended } },
    ONGOING,
    RESIGN,
    'req-ended'
  );
  expect(result).toBeNull();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.isSeed).toBe(false);
});

test('rethrows room refusals without seeding or reading SQL', async () => {
  let dbReads = 0;
  const { rooms, sent } = makeRecordingRooms(async () => ({
    ok: false,
    error: {
      type: ROOM_ERROR_TYPE.conflict,
      code: 'CHESS_GAME_OVER',
      reason: 'The multiplayer game is over.',
    },
  }));
  await expect(
    runLiveMatchCommand(
      {
        rooms,
        games: {
          byId: async () => {
            dbReads += 1;
            return ONGOING;
          },
        },
      },
      ONGOING,
      RESIGN,
      'req-refused'
    )
  ).rejects.toBeInstanceOf(MutationError);
  expect(dbReads).toBe(0);
  expect(sent).toHaveLength(1);
  expect(
    DecideMultiplayerGame({ ...RESIGN, gameId: ONGOING.id }).payload.kind
  ).toBe('resign');
});

const REFUSED_AS_BEHIND = {
  ok: false,
  error: {
    type: ROOM_ERROR_TYPE.conflict,
    code: MATCH_ROOM_BEHIND,
    reason: 'the room is behind the saved game',
  },
} as const;

test('brings a room behind the saved game up to date and asks once more', async () => {
  const next: MultiplayerGame = { ...ONGOING, revision: 3, turn: 'bob' };
  let told = false;
  const { rooms, sent } = makeRecordingRooms(async (call) => {
    if (call.isSeed) told = true;
    return told
      ? { ok: true, state: { [MATCH_GAME_KEY]: next } }
      : REFUSED_AS_BEHIND;
  });
  const result = await runLiveMatchCommand(
    { rooms, games: { byId: async () => ONGOING } },
    ONGOING,
    RESIGN,
    'req-behind'
  );
  expect(result?.revision).toBe(3);
  expect(sent.map(({ isSeed, mayBegin }) => ({ isSeed, mayBegin }))).toEqual([
    { isSeed: false, mayBegin: undefined },
    { isSeed: true, mayBegin: false },
    { isSeed: false, mayBegin: undefined },
  ]);
  expect(new Set(sent.map((call) => call.id)).size).toBe(3);
});

test('a room that cannot be brought up to date gets no second decision', async () => {
  const { rooms, sent } = makeRecordingRooms(async () => REFUSED_AS_BEHIND);
  await expect(
    runLiveMatchCommand(
      { rooms, games: { byId: async () => ONGOING } },
      ONGOING,
      RESIGN,
      'req-stuck'
    )
  ).rejects.toThrow('could not bring the matched room up to date');
  expect(sent).toHaveLength(2);
});

test('only a later state of the same game counts as progress', () => {
  const at = (change: Partial<MultiplayerGame>) =>
    hasForwardRoomProgress(ONGOING, { ...ONGOING, ...change });
  expect(at({})).toBe(false);
  expect(at({ revision: 3 })).toBe(true);
  expect(at({ outcome: 'white' })).toBe(true);
  expect(at({ fen: 'open:3' })).toBe(true);
  expect(at({ pgn: '1. e4 e5 2. Nf3' })).toBe(true);
  expect(at({ revision: 1, fen: 'open:1' })).toBe(false);
  expect(at({ id: 'game-live-2', revision: 9 })).toBe(false);
});

function makeSeedingRooms() {
  let seeded = false;
  const sentMessages: Array<{
    readonly id: string;
    readonly type: string;
    readonly payload: unknown;
    readonly mayBegin: boolean | undefined;
  }> = [];
  let roomState: Record<PropertyKey, unknown> = {};
  const rooms: RoomServicePort = {
    read: async () => roomState,
    hasAuthority: async () => true,
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
    send: async (_topic, id, payload, options) => {
      sentMessages.push({
        id,
        type: payload.type,
        payload: payload.payload,
        mayBegin: options?.mayBegin,
      });
      if (SeedMatchRoom.is(payload)) {
        const decided = matchRoomModule.decide(
          roomState,
          { id, ts: 1_000, payload },
          ROOM_SERVICE_IDENTITY
        );
        if (!decided.ok) return decided;
        seeded = true;
        roomState = decided.events.reduce(
          (acc, event) => matchRoomModule.reduce(acc, event),
          roomState
        );
        return { ok: true, state: roomState };
      }
      if (!seeded)
        return {
          ok: false,
          error: {
            type: ROOM_ERROR_TYPE.conflict,
            code: MATCH_NOT_IN_ROOM,
            reason: 'this game is unavailable',
          },
        };
      return { ok: true, state: roomState };
    },
  };
  return { rooms, sentMessages, state: () => roomState };
}

test('cold DO restart recovery atomically seeds game and standalone seatControls in one call', async () => {
  const aliceHash = await hashControlToken('alice-tab1');
  const bobHash = await hashControlToken('bob-tab2');
  const alice = {
    ownerId: 'alice',
    clientId: 'tab-1',
    tokenHash: aliceHash,
    epoch: 2,
  };
  const bob = {
    ownerId: 'bob',
    clientId: 'tab-2',
    tokenHash: bobHash,
    epoch: 4,
  };
  const { rooms, sentMessages, state } = makeSeedingRooms();
  await runLiveMatchCommand(
    {
      rooms,
      games: { byId: async () => ONGOING },
      readSeatControls: async () => [alice, bob],
    },
    ONGOING,
    RESIGN,
    'req-cold-restart'
  );
  expect(
    sentMessages.filter((call) => call.type === SeedMatchRoom.type)
  ).toEqual([
    {
      id: `match:${ONGOING.id}:initial`,
      type: SeedMatchRoom.type,
      payload: { game: ONGOING, controls: [alice, bob] },
      mayBegin: true,
    },
  ]);
  expect(
    sentMessages.filter((call) => call.type === SeatControlChanged.type)
  ).toEqual([]);
  expect(sentMessages).toHaveLength(3);
  expect(readMatchSeatControls(state())).toEqual({
    alice: { clientId: 'tab-1', tokenHash: aliceHash, epoch: 2 },
    bob: { clientId: 'tab-2', tokenHash: bobHash, epoch: 4 },
  });
});
