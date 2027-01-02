import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MATCH_GRANT_HEADER,
  signMatchGrantToken,
} from '@product/game-matchmaking-shared/match-grant';
import {
  MATCH_ROOM_MODULE,
  type MatchRoomGame,
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { createRoomServerDurableObject } from '@product/room-app-server/create-room-server-durable-object';
import type { DurableObjectInstanceState } from '@product/room-app-server/lazy-room-server-durable-object';

const AUTH_SECRET = 'do-upgrade-secret-0123456789abcdef0123456789abcdef';
const NOW_MS = 1_760_000_000_000;
const GAME_ID = 'do-match-1';
const TOPIC = matchRoomTopic(GAME_ID);

const OPENING_GAME: MatchRoomGame = {
  id: GAME_ID,
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: NOW_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  draw_votes: null,
  rematch_votes: null,
  rematch_of: null,
  white_rating: '1500',
  black_rating: '1500',
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

function createMemoryStorage(): DurableObjectInstanceState['storage'] {
  const data = new Map<string, unknown>();
  const storage: DurableObjectInstanceState['storage'] = {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (
      keyOrEntries: string | Record<string, unknown>,
      value?: unknown
    ) => {
      if (typeof keyOrEntries === 'string') {
        data.set(keyOrEntries, value);
      } else {
        for (const [k, v] of Object.entries(keyOrEntries)) data.set(k, v);
      }
    },
    delete: async (key: string) => data.delete(key),
    list: async <T>(opts?: { prefix?: string }) => {
      const prefix = opts?.prefix ?? '';
      const out = new Map<string, T>();
      for (const [k, v] of data) {
        if (k.startsWith(prefix)) out.set(k, v as T);
      }
      return out;
    },
    transaction: async (body) => body(storage),
    deleteAll: async () => {
      data.clear();
    },
  };
  return storage;
}

function makeFakeWebSocket(): WebSocket {
  let attachment: unknown;
  return {
    send: () => undefined,
    close: () => undefined,
    serializeAttachment: (v: unknown) => {
      attachment = v;
    },
    deserializeAttachment: () => attachment,
  } as unknown as WebSocket;
}

async function withFakeWebSocketPair<T>(work: () => Promise<T>): Promise<T> {
  const globals = globalThis as Record<string, unknown>;
  const prevPair = globals['WebSocketPair'];
  const prevResponse = globalThis.Response;
  globals['WebSocketPair'] = function FakeWebSocketPair() {
    return [makeFakeWebSocket(), makeFakeWebSocket()];
  };
  const PatchedResponse = class extends prevResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit) {
      super(body, init?.status === 101 ? { ...init, status: 200 } : init);
    }
  };
  globalThis.Response = PatchedResponse as typeof Response;
  try {
    return await work();
  } finally {
    if (prevPair === undefined) delete globals['WebSocketPair'];
    else globals['WebSocketPair'] = prevPair;
    globalThis.Response = prevResponse;
  }
}

function createDoInstance(authSecret: string | undefined) {
  const time = createHarnessClock({ startMs: NOW_MS });
  let nextId = 0;
  const RoomServer = createRoomServerDurableObject(
    {
      clock: time.clock,
      timers: time.timers,
      createId: () => `conn-${++nextId}`,
      random: () => 0.5,
      seed: 1n,
    },
    () => ({ flushWith: () => undefined })
  );
  const sockets: WebSocket[] = [];
  const state: DurableObjectInstanceState = {
    storage: createMemoryStorage(),
    acceptWebSocket: (ws) => sockets.push(ws),
    getWebSockets: () => sockets,
    blockConcurrencyWhile: (work) => work(),
    waitUntil: () => undefined,
  };
  const instance = new RoomServer(state, {
    ...(authSecret === undefined ? {} : { AUTH_SECRET: authSecret }),
  });
  const readRoomState = async () => {
    const res = await instance.fetch(
      new Request(
        `https://room.internal/room-service?module=${MATCH_ROOM_MODULE}&topic=${encodeURIComponent(TOPIC)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ operation: 'read' }),
        }
      )
    );
    return (await res.json()) as Record<string, unknown>;
  };
  const upgrade = (actorId: string, grant?: string) =>
    withFakeWebSocketPair(() =>
      instance.fetch(
        new Request(
          `https://room.internal/room?module=${MATCH_ROOM_MODULE}&topic=${encodeURIComponent(TOPIC)}`,
          {
            headers: {
              Upgrade: 'websocket',
              'x-actor-id': actorId,
              'x-actor-client-id': `${actorId}-tab`,
              'x-actor-grants':
                'chess:multiplayer-watch,chess:multiplayer-play',
              ...(grant === undefined ? {} : { [MATCH_GRANT_HEADER]: grant }),
            },
          }
        )
      )
    );
  return { upgrade, readRoomState };
}

test('production RoomServer DO verifies signed match grant on WebSocket upgrade, seeds directly without x-room-empty, and blocks tampering', async () => {
  const host = createDoInstance(AUTH_SECRET);
  const validGrant = await signMatchGrantToken({
    secret: AUTH_SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls: [],
    nowMs: NOW_MS,
  });

  const forgedRes = await host.upgrade(
    'alice',
    'forged.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  );
  expect(forgedRes.status).toBe(403);
  expect(matchRoomGame(await host.readRoomState())).toBeNull();

  const stolenRes = await host.upgrade('bob', validGrant);
  expect(stolenRes.status).toBe(403);
  expect(matchRoomGame(await host.readRoomState())).toBeNull();

  const okRes = await host.upgrade('alice', validGrant);
  expect(okRes.status).toBe(200);
  expect(okRes.headers.get('x-room-empty')).toBeNull();
  expect(matchRoomGame(await host.readRoomState())).toEqual(OPENING_GAME);

  const legacyHost = createDoInstance(AUTH_SECRET);
  const legacyRes = await legacyHost.upgrade('alice');
  expect(legacyRes.status).toBe(200);
  expect(legacyRes.headers.get('x-room-empty')).toBe('1');
  expect(matchRoomGame(await legacyHost.readRoomState())).toBeNull();

  const noSecretHost = createDoInstance(undefined);
  const failClosedRes = await noSecretHost.upgrade('alice', validGrant);
  expect(failClosedRes.status).toBe(403);
  expect(matchRoomGame(await noSecretHost.readRoomState())).toBeNull();
});
