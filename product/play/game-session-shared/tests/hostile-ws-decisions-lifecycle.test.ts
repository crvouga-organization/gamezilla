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
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { reconcileLiveGames } from '@product/game-matchmaking-shared/reconcile-live-games';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/simulation-execution';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import {
  createAuthoritativeFixture,
  type MatchServer,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-ws-lifecycle-1';
const ALL_GRANTS = [
  PERMISSION.gameMultiplayerWatch,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
] as const;
const ALICE_CONTROL = { clientId: 'alice-phone', token: 'tok-alice' };
const BOB_CONTROL = { clientId: 'bob-phone', token: 'tok-bob' };

function spaceStateFor(args: {
  readonly host: string;
  readonly seats?: readonly string[];
  readonly controls?: Readonly<
    Record<string, { readonly clientId: string; readonly token: string }>
  >;
  readonly initialized?: readonly string[];
}): RoomState {
  const seats = Object.fromEntries(
    (args.seats ?? [args.host]).map((id) => [id, { joinedAt: '2026-12-31' }])
  );
  return {
    ...SpaceMembersRoomAttr.hostMemberId(args.host),
    ...SpaceMembersRoomAttr.seats(seats),
    ...SpaceMembersRoomAttr.stopped(false),
    ...SpaceDeviceControlAttr.controls(args.controls ?? {}),
    ...SpaceDeviceControlAttr.initialized(args.initialized ?? []),
  };
}

function makeSeededGame(overrides: Partial<MatchRoomGame> = {}): MatchRoomGame {
  return {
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
    ...overrides,
  };
}

async function sendWire(args: {
  readonly server: MatchServer;
  readonly identity: string;
  readonly id: string;
  readonly ts: number;
  readonly payload: Message;
}): Promise<ServerToClientWire[]> {
  const received: ServerToClientWire[] = [];
  const peer = args.server.attach({
    id: `wire:${args.identity}:${args.id}`,
    actor: { id: args.identity, clientId: args.identity },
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

function hasCommitted(frames: readonly ServerToClientWire[]): boolean {
  return frames.some((frame) => frame.kind === ROOM_WIRE_KIND.committed);
}

async function openServer(
  seeded: MatchRoomGame,
  readRoom?: (topic: string) => Promise<RoomState>
) {
  const rules = createTurnGames([MINI_CHESS.registration]);
  const storage = new InMemoryRoomStorage();
  const time = createHarnessClock();
  time.clock.advance(1_000);
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: matchRoomTopic(seeded.id),
    module: simulationMatchRoom(rules),
    storage,
    ...time,
    authorize: createSpaceRoomAuthorizer([MINI_CHESS]),
    ...(readRoom === undefined ? {} : { readRoom }),
  });
  await server.ready;
  await server.injectServiceCommand({
    id: `seed:${seeded.id}`,
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(seeded),
  });
  return { server, time };
}

async function playOpeningAndResignDrop(
  f: Awaited<ReturnType<typeof createAuthoritativeFixture>>,
  serverWithRooms: MatchServer
) {
  for (const [revision, who, uci] of [
    [0, 'alice', 'f2f3'],
    [1, 'bob', 'e7e5'],
  ] as const) {
    const moved = await sendWire({
      server: serverWithRooms,
      identity: who,
      id: `move-${revision}`,
      ts: f.time.clock.now(),
      payload: SubmitMatchMove({ gameId: 'chess-dc-resign-1', revision, uci }),
    });
    expect(hasCommitted(moved)).toBe(true);
  }
  const alicePeer = serverWithRooms.attach({
    id: 'alice-disconnecting',
    actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
    grants: ALL_GRANTS,
    send: () => undefined,
  });
  await alicePeer.receive({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id: 'alice-resign-and-drop',
    ts: f.time.clock.now(),
    payload: SubmitMatchDecision({
      gameId: 'chess-dc-resign-1',
      kind: 'resign',
      spaceId: 'alice-space',
      spaceControl: ALICE_CONTROL,
    }),
  });
  alicePeer.close();
}

async function settleAndReconcile(
  f: Awaited<ReturnType<typeof createAuthoritativeFixture>>,
  rules: ReturnType<typeof createTurnGames>
) {
  const nowMs = f.time.clock.now();
  const prepared = await prepareSettleDueGame(
    f.db,
    { gameId: 'chess-dc-resign-1', nowMs },
    rules,
    f.env.rooms
  );
  expect(prepared.kind).toBe('room-synced');
  await f.db.transaction((tx) =>
    settleDueGame(
      tx,
      {
        gameId: 'chess-dc-resign-1',
        nowMs,
        serverNow: () => new Date(nowMs),
        createId: f.env.createId,
        prepared,
      },
      rules,
      f.env.rooms
    )
  );
  await f.db.transaction((tx) =>
    reconcileLiveGames(
      { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
      'after-resign'
    )
  );
}

test('opening lifecycle supports draw offer/decline and abort while preserving bothHaveMoved', async () => {
  const opening = makeSeededGame({ fen: 'mc:0', pgn: '', revision: 0 });
  const h = await openServer(opening, async () =>
    spaceStateFor({ host: 'alice', seats: ['alice', 'bob'] })
  );
  try {
    const decision = (
      identity: string,
      id: string,
      kind: 'resign' | 'abort' | 'offer-draw' | 'accept-draw' | 'decline-draw'
    ) =>
      sendWire({
        server: h.server,
        identity,
        id,
        ts: h.time.clock.now(),
        payload: SubmitMatchDecision({
          gameId: GAME_ID,
          kind,
          spaceId: 'alice-space',
        }),
      });
    expect(rejectedCode(await decision('alice', 'early', 'resign'))).toBe(
      'CHESS_ABORT_INSTEAD'
    );
    expect(hasCommitted(await decision('alice', 'offer', 'offer-draw'))).toBe(
      true
    );
    expect(matchRoomGame(h.server.getCommittedState())).toMatchObject({
      revision: 0,
      draw_offer_by: 'alice',
      draw_revision: 1,
    });
    expect(rejectedCode(await decision('alice', 'own', 'accept-draw'))).toBe(
      'CHESS_OWN_DRAW_OFFER'
    );
    expect(hasCommitted(await decision('bob', 'decline', 'decline-draw'))).toBe(
      true
    );
    expect(matchRoomGame(h.server.getCommittedState())).toMatchObject({
      revision: 0,
      draw_offer_by: '',
      draw_revision: 2,
    });
    expect(hasCommitted(await decision('bob', 'abort', 'abort'))).toBe(true);
    expect(matchRoomGame(h.server.getCommittedState())).toMatchObject({
      outcome: 'aborted',
      reason: 'abort',
      revision: 1,
    });
  } finally {
    h.server.dispose();
  }
});

test('settles timeout before a late resign so an honest player never loses after opponent flags', async () => {
  const flagged = makeSeededGame({
    turn: 'alice',
    white_ms: 1_000,
    clock_at_ms: 1_000,
  });
  const h = await openServer(flagged, async () =>
    spaceStateFor({ host: 'bob', seats: ['alice', 'bob'] })
  );
  try {
    h.time.clock.advance(5_000);
    const lateResign = await sendWire({
      server: h.server,
      identity: 'bob',
      id: 'bob-late-resign',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'bob-space',
      }),
    });
    expect(hasCommitted(lateResign)).toBe(true);
    expect(matchRoomGame(h.server.getCommittedState())).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
      revision: 3,
    });
  } finally {
    h.server.dispose();
  }
});

test('immediate client disconnect right after WS resign still persists and settles via upkeep and reconcile', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, 'chess-dc-resign-1');
  const rules = createTurnGames([MINI_CHESS.registration]);
  const spaceState = spaceStateFor({
    host: 'alice',
    seats: ['alice', 'bob'],
    controls: { alice: ALICE_CONTROL, bob: BOB_CONTROL },
    initialized: ['alice', 'bob'],
  });
  const serverWithRooms = new RoomServer<RoomState, Message, Message, string>({
    topic: f.topic,
    module: simulationMatchRoom(rules),
    storage: f.storage,
    ...f.time,
    authorize: createSpaceRoomAuthorizer([MINI_CHESS]),
    readRoom: async () => spaceState,
  });
  await serverWithRooms.ready;
  try {
    await playOpeningAndResignDrop(f, serverWithRooms);
    serverWithRooms.dispose();
    const restarted = await f.coldRestart();
    expect(matchRoomGame(restarted.getCommittedState())).toMatchObject({
      outcome: 'black',
      reason: 'resignation',
      revision: 3,
    });
    await settleAndReconcile(f, rules);
    const settled = await new MultiplayerGameRepository(f.db).byId(
      'chess-dc-resign-1'
    );
    expect(settled).toMatchObject({
      outcome: 'black',
      reason: 'resignation',
      revision: 3,
    });
    expect(settled?.white_rating_diff).not.toBeNull();
    expect(settled?.black_rating_diff).not.toBeNull();
  } finally {
    serverWithRooms.dispose();
    await f.dispose();
  }
});

test('disconnecting during async readRoom before commit drops the resign and keeps the game ongoing', async () => {
  const seeded = makeSeededGame();
  const midReadStarted = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<RoomState>();
  const h = await openServer(seeded, () => {
    midReadStarted.resolve();
    return delayed.promise;
  });
  try {
    const peer = h.server.attach({
      id: 'drop-mid-read',
      actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
      grants: ALL_GRANTS,
      send: () => undefined,
    });
    const received = peer.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'mid-read-resign',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    await midReadStarted.promise;
    peer.close();
    delayed.resolve(
      spaceStateFor({
        host: 'alice',
        controls: { alice: ALICE_CONTROL },
        initialized: ['alice'],
      })
    );
    await received;
    expect(matchRoomGame(h.server.getCommittedState())).toEqual(seeded);
  } finally {
    h.server.dispose();
  }
});
