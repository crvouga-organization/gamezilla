import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  readMatchSeatControls,
  SeatControlChanged,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/simulation-execution';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import {
  type MatchServer,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-ws-standalone-1';
const ALL_GRANTS = [
  PERMISSION.gameMultiplayerWatch,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
] as const;

const SEEDED: MatchRoomGame = {
  id: GAME_ID,
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  fen: 'mc:2',
  pgn: '[Event "?"]\n[Result "*"]\n\n1. f3 e5 *',
  revision: 2,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: 'mini-chess/5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: 1_000,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  draw_votes: null,
  rematch_votes: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  setup_ready: null,
};

async function sendDecision(args: {
  readonly server: MatchServer;
  readonly clientId: string;
  readonly id: string;
  readonly ts: number;
  readonly payload: Message;
}): Promise<ServerToClientWire[]> {
  const received: ServerToClientWire[] = [];
  const peer = args.server.attach({
    id: `wire:alice:${args.id}`,
    actor: { id: 'alice', clientId: args.clientId },
    grants: ALL_GRANTS,
    send: (raw) => {
      const parsed = parseServerToClientWire(raw);
      if (parsed !== null) received.push(parsed);
    },
  });
  await peer.receive({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id: args.id,
    ts: args.ts,
    payload: args.payload,
  });
  peer.close();
  return received;
}

function rejectedCode(
  frames: readonly ServerToClientWire[]
): string | undefined {
  for (const frame of frames) {
    if (frame.kind === ROOM_WIRE_KIND.rejected && 'code' in frame.error)
      return frame.error.code;
  }
  return undefined;
}

async function openSeededStandaloneRoom() {
  let reads = 0;
  const time = createHarnessClock();
  time.clock.advance(1_000);
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: matchRoomTopic(GAME_ID),
    module: simulationMatchRoom(createTurnGames([MINI_CHESS.registration])),
    storage: new InMemoryRoomStorage(),
    ...time,
    authorize: createSpaceRoomAuthorizer([MINI_CHESS]),
    readRoom: async () => {
      reads += 1;
      return {};
    },
  });
  await server.ready;
  await server.injectServiceCommand({
    id: `seed:${GAME_ID}`,
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(SEEDED),
  });
  const hashV1 = await hashControlToken('tok-alice');
  const hashV2 = await hashControlToken('tok-alice-v2');
  await server.injectServiceCommand({
    id: 'seat-v2',
    identity: ROOM_SERVICE_IDENTITY,
    payload: SeatControlChanged({
      ownerId: 'alice',
      clientId: 'alice-tab2',
      tokenHash: hashV2,
      epoch: 2,
    }),
  });
  await server.injectServiceCommand({
    id: 'seat-v1-stale',
    identity: ROOM_SERVICE_IDENTITY,
    payload: SeatControlChanged({
      ownerId: 'alice',
      clientId: 'alice-phone',
      tokenHash: hashV1,
      epoch: 1,
    }),
  });
  return { server, time, hashV2, reads: () => reads };
}

function invalidDecisions(hashV2: string) {
  return [
    { id: 'missing', clientId: 'alice-tab2' },
    {
      id: 'stale-v1',
      clientId: 'alice-phone',
      spaceControl: { clientId: 'alice-phone', token: 'tok-alice' },
    },
    {
      id: 'stolen-hash-as-token',
      clientId: 'alice-tab2',
      spaceControl: { clientId: 'alice-tab2', token: hashV2 },
    },
    {
      id: 'spoofed-ws-client',
      clientId: 'alice-laptop',
      spaceControl: { clientId: 'alice-tab2', token: 'tok-alice-v2' },
    },
  ] as const;
}

test('standalone admitMatchDecision uses seatControl hashes with zero readRoom, ignores stale epochs, and blocks tokenHash theft or spoofed clientId', async () => {
  const { server, time, hashV2, reads } = await openSeededStandaloneRoom();
  try {
    expect(readMatchSeatControls(server.getCommittedState())['alice']).toEqual({
      clientId: 'alice-tab2',
      tokenHash: hashV2,
      epoch: 2,
    });
    expect(JSON.stringify(server.getCommittedState())).not.toContain(
      'tok-alice-v2'
    );
    for (const attempt of invalidDecisions(hashV2)) {
      const frames = await sendDecision({
        server,
        clientId: attempt.clientId,
        id: attempt.id,
        ts: time.clock.now(),
        payload: SubmitMatchDecision({
          gameId: GAME_ID,
          kind: 'offer-draw',
          ...('spaceControl' in attempt
            ? { spaceControl: attempt.spaceControl }
            : {}),
        }),
      });
      expect(rejectedCode(frames)).toBe('MULTIPLAYER_DEVICE_CONTROL_CHANGED');
    }
    const okFrames = await sendDecision({
      server,
      clientId: 'alice-tab2',
      id: 'standalone-valid',
      ts: time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'offer-draw',
        spaceControl: { clientId: 'alice-tab2', token: 'tok-alice-v2' },
      }),
    });
    expect(
      okFrames.some((frame) => frame.kind === ROOM_WIRE_KIND.committed)
    ).toBe(true);
    expect(reads()).toBe(0);
  } finally {
    server.dispose();
  }
});
