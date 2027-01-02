import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import {
  signMatchGrantToken,
  verifyAndSeedMatchRoomGrant,
} from '@product/game-matchmaking-shared/match-grant';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  readMatchSeatControls,
  type SeatControlChangedPayload,
} from '@product/game-matchmaking-shared/simulation-execution';

const SECRET = 'room-lifecycle-grant-secret-0123456789abcdef012345';
const NOW_MS = 1_760_000_000_000;
const GAME_ID = 'lifecycle-match-1';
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
  black_rating: '1520',
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

async function openMatchRoomServer(topic = TOPIC) {
  const time = createHarnessClock({ startMs: NOW_MS });
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic,
    module: matchRoomModule,
    storage: new InMemoryRoomStorage(),
    ...time,
  });
  await server.ready;
  return server;
}

test('signed match grant seeds empty RoomServer with game and standalone controls, and supports 4-player seats', async () => {
  const aliceHash = await hashControlToken('alice-tok');
  const bobHash = await hashControlToken('bob-tok');
  const controls: readonly SeatControlChangedPayload[] = [
    { ownerId: 'alice', clientId: 'alice-tab', tokenHash: aliceHash, epoch: 1 },
    { ownerId: 'bob', clientId: 'bob-phone', tokenHash: bobHash, epoch: 3 },
  ];
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls,
    nowMs: NOW_MS,
  });
  const server = await openMatchRoomServer();
  try {
    expect(
      await verifyAndSeedMatchRoomGrant({
        token,
        secret: SECRET,
        topic: TOPIC,
        actorId: 'alice',
        nowMs: NOW_MS + 1_000,
        server,
      })
    ).toEqual({ ok: true, seeded: true });
    const state = await server.readCommittedState();
    expect(matchRoomGame(state)).toEqual(OPENING_GAME);
    expect(readMatchSeatControls(state)).toEqual({
      alice: { clientId: 'alice-tab', tokenHash: aliceHash, epoch: 1 },
      bob: { clientId: 'bob-phone', tokenHash: bobHash, epoch: 3 },
    });
  } finally {
    server.dispose();
  }

  const fourPlayer: MatchRoomGame = {
    ...OPENING_GAME,
    id: 'four-player-1',
    red_id: 'carol',
    blue_id: 'dave',
    red_ms: 300_000,
    blue_ms: 300_000,
  };
  const fourTopic = matchRoomTopic(fourPlayer.id);
  const fourToken = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'dave',
    game: fourPlayer,
    controls: [],
    nowMs: NOW_MS,
  });
  const fourServer = await openMatchRoomServer(fourTopic);
  try {
    expect(
      await verifyAndSeedMatchRoomGrant({
        token: fourToken,
        secret: SECRET,
        topic: fourTopic,
        actorId: 'dave',
        nowMs: NOW_MS,
        server: fourServer,
      })
    ).toEqual({ ok: true, seeded: true });
    expect(matchRoomGame(await fourServer.readCommittedState())).toEqual(
      fourPlayer
    );
  } finally {
    fourServer.dispose();
  }
});

test('hostile client cannot re-seed an active RoomServer or resurrect a retired RoomServer with a valid unexpired grant', async () => {
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls: [],
    nowMs: NOW_MS,
  });
  const server = await openMatchRoomServer();
  try {
    expect(
      await verifyAndSeedMatchRoomGrant({
        token,
        secret: SECRET,
        topic: TOPIC,
        actorId: 'alice',
        nowMs: NOW_MS + 1_000,
        server,
      })
    ).toEqual({ ok: true, seeded: true });

    const movedGame: MatchRoomGame = {
      ...OPENING_GAME,
      revision: 1,
      turn: 'bob',
      pgn: '1. e4',
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    };
    const advanced = await server.injectServiceCommand({
      id: 'move-1',
      identity: ROOM_SERVICE_IDENTITY,
      payload: MultiplayerGameChanged(movedGame),
    });
    expect(advanced.ok).toBe(true);

    expect(
      await verifyAndSeedMatchRoomGrant({
        token,
        secret: SECRET,
        topic: TOPIC,
        actorId: 'alice',
        nowMs: NOW_MS + 2_000,
        server,
      })
    ).toEqual({ ok: true, seeded: false });
    expect(matchRoomGame(await server.readCommittedState())).toEqual(movedGame);

    expect(
      await verifyAndSeedMatchRoomGrant({
        token: `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`,
        secret: SECRET,
        topic: TOPIC,
        actorId: 'alice',
        nowMs: NOW_MS + 2_000,
        server,
      })
    ).toEqual({ ok: false, reason: 'invalid_signature' });

    const retired = await server.injectServiceCommand({
      id: 'finish-1',
      identity: ROOM_SERVICE_IDENTITY,
      payload: MultiplayerGameChanged({
        ...movedGame,
        revision: 2,
        outcome: 'white',
        reason: 'resign',
        turn: '',
      }),
      isLast: true,
    });
    expect(retired.ok).toBe(true);

    expect(
      await verifyAndSeedMatchRoomGrant({
        token,
        secret: SECRET,
        topic: TOPIC,
        actorId: 'alice',
        nowMs: NOW_MS + 3_000,
        server,
      })
    ).toEqual({ ok: true, seeded: false });
    expect(matchRoomGame(await server.readCommittedState())).toBeNull();
  } finally {
    server.dispose();
  }
});
