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
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/simulation-execution';
import {
  admitMatchDecision,
  submitDoTurnDecision,
} from '@product/game-session-shared/simulation-match-checkpoint';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import { MINI_CHESS } from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-ws-read-guards-1';
const ALL_GRANTS = [
  PERMISSION.gameMultiplayerWatch,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
] as const;
const ALICE_CONTROL = { clientId: 'alice-phone', token: 'tok-alice' };

const ALICE_SPACE: RoomState = {
  ...SpaceMembersRoomAttr.hostMemberId('alice'),
  ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-12-31' } }),
  ...SpaceMembersRoomAttr.stopped(false),
  ...SpaceDeviceControlAttr.controls({ alice: ALICE_CONTROL }),
  ...SpaceDeviceControlAttr.initialized(['alice']),
};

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

async function openServer(
  readRoom: ((topic: string) => Promise<RoomState>) | undefined
) {
  const rules = createTurnGames([MINI_CHESS.registration]);
  const storage = new InMemoryRoomStorage();
  const time = createHarnessClock();
  time.clock.advance(1_000);
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: matchRoomTopic(GAME_ID),
    module: simulationMatchRoom(rules),
    storage,
    ...time,
    authorize: createSpaceRoomAuthorizer([MINI_CHESS]),
    ...(readRoom === undefined ? {} : { readRoom }),
  });
  await server.ready;
  await server.injectServiceCommand({
    id: `seed:${GAME_ID}`,
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(SEEDED),
  });
  return { server, time };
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

test('fails closed when readRoom is absent', async () => {
  const absent = await openServer(undefined);
  try {
    const frames: ServerToClientWire[] = [];
    const peer = absent.server.attach({
      id: 'no-reader',
      actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
      grants: ALL_GRANTS,
      send: (raw) => {
        const parsed = parseServerToClientWire(raw);
        if (parsed !== null) frames.push(parsed);
      },
    });
    await peer.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'no-reader',
      ts: absent.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
      }),
    });
    peer.close();
    expect(rejectedCode(frames)).toBe('MULTIPLAYER_DEVICE_CONTROL_CHANGED');
    expect(matchRoomGame(absent.server.getCommittedState())).toEqual(SEEDED);
  } finally {
    absent.server.dispose();
  }
});

test('fails closed when readRoom hangs past timeout', async () => {
  const started = Promise.withResolvers<void>();
  const hung = await openServer(() => {
    started.resolve();
    return new Promise<RoomState>(() => undefined);
  });
  try {
    const frames: ServerToClientWire[] = [];
    const peer = hung.server.attach({
      id: 'timeout-peer',
      actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
      grants: ALL_GRANTS,
      send: (raw) => {
        const parsed = parseServerToClientWire(raw);
        if (parsed !== null) frames.push(parsed);
      },
    });
    const pending = peer.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'timeout-resign',
      ts: hung.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    await started.promise;
    hung.time.clock.advance(2_000);
    await pending;
    peer.close();
    expect(rejectedCode(frames)).toBe('MULTIPLAYER_DEVICE_CONTROL_CHANGED');
    expect(matchRoomGame(hung.server.getCommittedState())).toEqual(SEEDED);
  } finally {
    hung.server.dispose();
  }
});

test('closes sockets whose session expires while awaiting readRoom', async () => {
  let closedCode: number | undefined;
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<RoomState>();
  const h = await openServer(() => {
    started.resolve();
    return delayed.promise;
  });
  try {
    const frames: ServerToClientWire[] = [];
    const peer = h.server.attach({
      id: 'expiring-peer',
      actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
      grants: [...ALL_GRANTS, `session-until:${h.time.clock.now() + 50}`],
      send: (raw) => {
        const parsed = parseServerToClientWire(raw);
        if (parsed !== null) frames.push(parsed);
      },
      close: (code) => {
        closedCode = code;
      },
    });
    const pending = peer.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'expiring-resign',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    await started.promise;
    h.time.clock.advance(100);
    delayed.resolve(ALICE_SPACE);
    await pending;
    expect(closedCode).toBe(4001);
    expect(frames.some((f) => f.kind === ROOM_WIRE_KIND.rejected)).toBe(true);
    expect(matchRoomGame(h.server.getCommittedState())).toEqual(SEEDED);
  } finally {
    h.server.dispose();
  }
});

test('admitMatchDecision supports timerless readRoom success and fails closed on throw', async () => {
  const rules = createTurnGames([MINI_CHESS.registration]);
  const command = {
    id: 'no-timers',
    ts: 1_000,
    clientId: ALICE_CONTROL.clientId,
    payload: SubmitMatchDecision({
      gameId: GAME_ID,
      kind: 'resign',
      spaceId: 'alice-space',
      spaceControl: ALICE_CONTROL,
    }),
  };
  const roomState: RoomState = { [MATCH_GAME_KEY]: SEEDED };
  expect(
    await admitMatchDecision(
      {
        state: roomState,
        command,
        identity: 'alice',
        readRoom: async () => ALICE_SPACE,
        timers: undefined,
      },
      rules
    )
  ).toBeNull();
  const failed = await admitMatchDecision(
    {
      state: roomState,
      command,
      identity: 'alice',
      readRoom: async () => {
        throw new Error('boom');
      },
      timers: undefined,
    },
    rules
  );
  expect(failed !== null && 'code' in failed ? failed.code : undefined).toBe(
    'MULTIPLAYER_DEVICE_CONTROL_CHANGED'
  );
});

function makeTurnLimitedRules() {
  const baseCaps = MINI_CHESS.registration.capabilities;
  if (baseCaps.history === undefined)
    throw new Error('expected history capability');
  return createTurnGames([
    {
      ...MINI_CHESS.registration,
      capabilities: {
        ...baseCaps,
        history: baseCaps.history,
        matchmaking: {
          namespace: 'mini-chess/',
          turnLimit: { seconds: 30, winners: () => ['white'] },
          notice: {
            side: (side) => side,
            ending: () => undefined,
            timeoutDraw: () => 'drawn on time',
          },
        },
      },
    },
  ]);
}

test('covers missing gameId, non-DO game, turn-limit resign fallback, direct refusal, and duplicate draw offer', () => {
  const rules = createTurnGames([MINI_CHESS.registration]);
  const turnLimitedRules = makeTurnLimitedRules();
  const resignCmd = {
    ts: 1_000,
    payload: SubmitMatchDecision({
      gameId: GAME_ID,
      kind: 'resign',
      spaceId: 'alice-space',
    }),
  };
  expect(submitDoTurnDecision({}, resignCmd, 'alice', rules)).toMatchObject({
    ok: false,
    error: { code: 'CHESS_GAME_UNAVAILABLE' },
  });
  expect(
    submitDoTurnDecision(
      { [MATCH_GAME_KEY]: { ...SEEDED, setup_ready: 'white' } },
      resignCmd,
      'alice',
      rules
    )
  ).toMatchObject({
    ok: false,
    error: { reason: 'this game cannot run decisions in the room' },
  });
  expect(
    submitDoTurnDecision(
      { [MATCH_GAME_KEY]: SEEDED },
      resignCmd,
      'alice',
      turnLimitedRules
    )
  ).toMatchObject({
    ok: false,
    error: { code: 'CHESS_GAME_UNAVAILABLE' },
  });
  expect(
    submitDoTurnDecision(
      { [MATCH_GAME_KEY]: { ...SEEDED, draw_offer_by: 'alice' } },
      {
        ts: 1_000,
        payload: SubmitMatchDecision({
          gameId: GAME_ID,
          kind: 'offer-draw',
          spaceId: 'alice-space',
        }),
      },
      'alice',
      rules
    )
  ).toEqual({ ok: true, events: [] });
});
