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
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import {
  CLIENT_MATCH_DECISION_KINDS,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/match-room-decision';
import { reconcileLiveGames } from '@product/game-matchmaking-shared/reconcile-live-games';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { simulationCommandPermission } from '@product/game-session-shared/simulation-command-permission';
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

const GAME_ID = 'chess-ws-decision-1';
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
  readonly stopped?: boolean;
}): RoomState {
  const seats = Object.fromEntries(
    (args.seats ?? [args.host]).map((id) => [id, { joinedAt: '2026-12-31' }])
  );
  return {
    ...SpaceMembersRoomAttr.hostMemberId(args.host),
    ...SpaceMembersRoomAttr.seats(seats),
    ...SpaceMembersRoomAttr.stopped(args.stopped ?? false),
    ...SpaceDeviceControlAttr.controls(args.controls ?? {}),
    ...SpaceDeviceControlAttr.initialized(args.initialized ?? []),
  };
}

async function sendDecision(args: {
  readonly server: MatchServer;
  readonly identity: string;
  readonly clientId?: string;
  readonly grants?: readonly string[];
  readonly id: string;
  readonly ts: number;
  readonly payload: Message;
}): Promise<ServerToClientWire[]> {
  const received: ServerToClientWire[] = [];
  const peer = args.server.attach({
    id: `wire:${args.identity}:${args.id}`,
    actor: { id: args.identity, clientId: args.clientId ?? args.identity },
    grants: args.grants ?? ALL_GRANTS,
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

function rejectedCode(frames: readonly ServerToClientWire[]): string | undefined {
  for (const frame of frames) {
    if (frame.kind === ROOM_WIRE_KIND.rejected && 'code' in frame.error)
      return frame.error.code;
  }
  return undefined;
}

function hasRejected(frames: readonly ServerToClientWire[]): boolean {
  return frames.some((frame) => frame.kind === ROOM_WIRE_KIND.rejected);
}

function hasCommitted(frames: readonly ServerToClientWire[]): boolean {
  return frames.some((frame) => frame.kind === ROOM_WIRE_KIND.committed);
}

async function openControlledServer(
  seeded: MatchRoomGame,
  readRoom: ((topic: string) => Promise<RoomState>) | undefined
) {
  const rules = createTurnGames([MINI_CHESS.registration]);
  const storage = new InMemoryRoomStorage();
  const time = createHarnessClock();
  time.clock.advance(1_000);
  const topic = matchRoomTopic(seeded.id);
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic,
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
  return { server, storage, time, topic };
}

function makeSeededGame(
  overrides: Partial<MatchRoomGame> = {}
): MatchRoomGame {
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

test('permission mapping keeps resign on gameMultiplayerResign, draw/abort on gameMultiplayerPlay, and DecideMultiplayerGame service-only', () => {
  const topic = matchRoomTopic(GAME_ID);
  expect(
    simulationCommandPermission(
      SubmitMatchDecision({ gameId: GAME_ID, kind: 'resign', spaceId: 's1' }),
      topic
    )?.key
  ).toBe(PERMISSION.gameMultiplayerResign);
  for (const kind of [
    'abort',
    'offer-draw',
    'accept-draw',
    'decline-draw',
  ] as const) {
    expect(
      simulationCommandPermission(
        SubmitMatchDecision({ gameId: GAME_ID, kind, spaceId: 's1' }),
        topic
      )?.key
    ).toBe(PERMISSION.gameMultiplayerPlay);
  }
  expect(
    simulationCommandPermission(
      DecideMultiplayerGame({
        kind: 'resign',
        gameId: GAME_ID,
        actorId: 'alice',
      }),
      topic
    )?.key
  ).toBe('room.service');
});

test('refuses missing grants and spoofed actorId payloads without mutating match state', async () => {
  const seeded = makeSeededGame();
  const h = await openControlledServer(seeded, async () =>
    spaceStateFor({
      host: 'alice',
      controls: { alice: ALICE_CONTROL },
      initialized: ['alice'],
    })
  );
  try {
    const resignNoGrant = await sendDecision({
      server: h.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      grants: [PERMISSION.gameMultiplayerWatch, PERMISSION.gameMultiplayerPlay],
      id: 'resign-no-grant',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    expect(hasRejected(resignNoGrant)).toBe(true);

    const drawNoGrant = await sendDecision({
      server: h.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      grants: [
        PERMISSION.gameMultiplayerWatch,
        PERMISSION.gameMultiplayerResign,
      ],
      id: 'draw-no-grant',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'offer-draw',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    expect(hasRejected(drawNoGrant)).toBe(true);

    const spoofed: Message = {
      type: SubmitMatchDecision.type,
      payload: {
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        actorId: 'bob',
      },
    };
    const spoofedRes = await sendDecision({
      server: h.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      id: 'spoofed-actor',
      ts: h.time.clock.now(),
      payload: spoofed,
    });
    expect(hasRejected(spoofedRes)).toBe(true);
    expect(matchRoomGame(h.server.getCommittedState())).toEqual(seeded);
  } finally {
    h.server.dispose();
  }
});

test('refuses non-seated actor, paused match, bot seat, and post-terminal decisions without calling readRoom', async () => {
  let reads = 0;
  const readRoom = async () => {
    reads += 1;
    return spaceStateFor({ host: 'alice' });
  };
  const cases = [
    {
      name: 'non-seated',
      game: makeSeededGame(),
      identity: 'eve',
      code: 'CHESS_MATCHED_ONLY',
    },
    {
      name: 'paused',
      game: makeSeededGame({ paused_at_ms: 1_000 }),
      identity: 'alice',
      code: 'CHESS_PLAY_UNAVAILABLE',
    },
    {
      name: 'bot-seat',
      game: makeSeededGame({ stand_ins: 'white' }),
      identity: 'alice',
      code: 'CHESS_SEAT_LEFT',
    },
    {
      name: 'post-terminal-resignation',
      game: makeSeededGame({
        outcome: 'black',
        reason: 'resignation',
        turn: '',
        revision: 3,
      }),
      identity: 'alice',
      code: 'CHESS_GAME_OVER',
    },
    {
      name: 'post-terminal-checkmate',
      game: makeSeededGame({
        outcome: 'white',
        reason: 'checkmate',
        turn: '',
        revision: 4,
      }),
      identity: 'bob',
      code: 'CHESS_GAME_OVER',
    },
  ];
  for (const scenario of cases) {
    const h = await openControlledServer(scenario.game, readRoom);
    try {
      for (const kind of CLIENT_MATCH_DECISION_KINDS) {
        const frames = await sendDecision({
          server: h.server,
          identity: scenario.identity,
          id: `${scenario.name}-${kind}`,
          ts: h.time.clock.now(),
          payload: SubmitMatchDecision({
            gameId: GAME_ID,
            kind,
            spaceId: 'alice-space',
          }),
        });
        expect(rejectedCode(frames)).toBe(scenario.code);
      }
      expect(matchRoomGame(h.server.getCommittedState())).toEqual(
        scenario.game
      );
    } finally {
      h.server.dispose();
    }
  }
  expect(reads).toBe(0);
});

test('enforces full SpaceDeviceControlAttr parity including guest control, token replay defense, and fail-closed readRoom', async () => {
  const spaces: Record<string, RoomState> = {
    'space:shared': spaceStateFor({
      host: 'bob',
      seats: ['bob', 'alice'],
      controls: { alice: ALICE_CONTROL, bob: BOB_CONTROL },
      initialized: ['alice', 'bob'],
    }),
    'space:initialized-empty': spaceStateFor({
      host: 'alice',
      controls: {},
      initialized: ['alice'],
    }),
    'space:stopped': spaceStateFor({
      host: 'alice',
      controls: { alice: ALICE_CONTROL },
      initialized: ['alice'],
      stopped: true,
    }),
    'space:other': spaceStateFor({ host: 'carol', seats: ['carol'] }),
  };
  const seeded = makeSeededGame();
  const h = await openControlledServer(seeded, async (topic) => {
    if (topic === 'space:boom') throw new Error('space unavailable');
    return spaces[topic] ?? {};
  });
  try {
    const refusedCases = [
      { id: 'missing-control', spaceId: 'shared', clientId: 'alice-phone' },
      {
        id: 'wrong-client',
        spaceId: 'shared',
        clientId: 'alice-laptop',
        spaceControl: { clientId: 'alice-laptop', token: ALICE_CONTROL.token },
      },
      {
        id: 'wrong-token',
        spaceId: 'shared',
        clientId: 'alice-phone',
        spaceControl: { clientId: 'alice-phone', token: 'wrong-token' },
      },
      {
        id: 'replayed-token-other-socket',
        spaceId: 'shared',
        clientId: 'alice-laptop',
        spaceControl: ALICE_CONTROL,
      },
      {
        id: 'initialized-no-control',
        spaceId: 'initialized-empty',
        clientId: 'alice-phone',
      },
      {
        id: 'stopped-space',
        spaceId: 'stopped',
        clientId: 'alice-phone',
        spaceControl: ALICE_CONTROL,
      },
      {
        id: 'non-member-space',
        spaceId: 'other',
        clientId: 'alice-phone',
        spaceControl: ALICE_CONTROL,
      },
      {
        id: 'missing-space',
        spaceId: 'does-not-exist',
        clientId: 'alice-phone',
      },
      {
        id: 'read-room-error',
        spaceId: 'boom',
        clientId: 'alice-phone',
        spaceControl: ALICE_CONTROL,
      },
    ];
    for (const attempt of refusedCases) {
      const frames = await sendDecision({
        server: h.server,
        identity: 'alice',
        clientId: attempt.clientId,
        id: attempt.id,
        ts: h.time.clock.now(),
        payload: SubmitMatchDecision({
          gameId: GAME_ID,
          kind: 'offer-draw',
          spaceId: attempt.spaceId,
          ...(attempt.spaceControl === undefined
            ? {}
            : { spaceControl: attempt.spaceControl }),
        }),
      });
      expect(rejectedCode(frames)).toBe('MULTIPLAYER_DEVICE_CONTROL_CHANGED');
    }
    expect(matchRoomGame(h.server.getCommittedState())).toEqual(seeded);

    const guestAllowed = await sendDecision({
      server: h.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      id: 'guest-valid-offer',
      ts: h.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'offer-draw',
        spaceId: 'shared',
        spaceControl: ALICE_CONTROL,
      }),
    });
    expect(hasCommitted(guestAllowed)).toBe(true);
    expect(matchRoomGame(h.server.getCommittedState())).toMatchObject({
      revision: 2,
      draw_offer_by: 'alice',
      draw_revision: 1,
    });
  } finally {
    h.server.dispose();
  }
});

test('fails closed when readRoom is absent or times out, and closes sockets whose session expires mid-read', async () => {
  const seeded = makeSeededGame();
  const withoutReader = await openControlledServer(seeded, undefined);
  try {
    const frames = await sendDecision({
      server: withoutReader.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      id: 'no-reader',
      ts: withoutReader.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
      }),
    });
    expect(rejectedCode(frames)).toBe('MULTIPLAYER_DEVICE_CONTROL_CHANGED');
    expect(matchRoomGame(withoutReader.server.getCommittedState())).toEqual(
      seeded
    );
  } finally {
    withoutReader.server.dispose();
  }

  let closedCode: number | undefined;
  const expiringStarted = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<RoomState>();
  const expiring = await openControlledServer(seeded, () => {
    expiringStarted.resolve();
    return delayed.promise;
  });
  try {
    const received: ServerToClientWire[] = [];
    const peer = expiring.server.attach({
      id: 'expiring-peer',
      actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
      grants: [...ALL_GRANTS, `session-until:${expiring.time.clock.now() + 50}`],
      send: (raw) => {
        const parsed = parseServerToClientWire(raw);
        if (parsed !== null) received.push(parsed);
      },
      close: (code) => {
        closedCode = code;
      },
    });
    const pending = peer.receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: 'expiring-resign',
      ts: expiring.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    await expiringStarted.promise;
    expiring.time.clock.advance(100);
    delayed.resolve(
      spaceStateFor({
        host: 'alice',
        controls: { alice: ALICE_CONTROL },
        initialized: ['alice'],
      })
    );
    await pending;
    expect(closedCode).toBe(4001);
    expect(hasRejected(received)).toBe(true);
    expect(matchRoomGame(expiring.server.getCommittedState())).toEqual(seeded);
  } finally {
    expiring.server.dispose();
  }

  const hungStarted = Promise.withResolvers<void>();
  const hung = await openControlledServer(seeded, () => {
    hungStarted.resolve();
    return new Promise<RoomState>(() => undefined);
  });
  try {
    const pending = sendDecision({
      server: hung.server,
      identity: 'alice',
      clientId: ALICE_CONTROL.clientId,
      id: 'timeout-resign',
      ts: hung.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
        spaceControl: ALICE_CONTROL,
      }),
    });
    await hungStarted.promise;
    hung.time.clock.advance(2_000);
    expect(rejectedCode(await pending)).toBe(
      'MULTIPLAYER_DEVICE_CONTROL_CHANGED'
    );
    expect(matchRoomGame(hung.server.getCommittedState())).toEqual(seeded);
  } finally {
    hung.server.dispose();
  }
});

test('supports abort/draw lifecycle, preserves opening bothHaveMoved, and settles timeout before late resign', async () => {
  const opening = makeSeededGame({ fen: 'mc:0', pgn: '', revision: 0 });
  const h1 = await openControlledServer(opening, async () =>
    spaceStateFor({ host: 'alice', seats: ['alice', 'bob'] })
  );
  try {
    const earlyResign = await sendDecision({
      server: h1.server,
      identity: 'alice',
      id: 'early-resign',
      ts: h1.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'alice-space',
      }),
    });
    expect(rejectedCode(earlyResign)).toBe('CHESS_ABORT_INSTEAD');

    const offer = await sendDecision({
      server: h1.server,
      identity: 'alice',
      id: 'opening-offer',
      ts: h1.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'offer-draw',
        spaceId: 'alice-space',
      }),
    });
    expect(hasCommitted(offer)).toBe(true);
    expect(matchRoomGame(h1.server.getCommittedState())).toMatchObject({
      revision: 0,
      draw_offer_by: 'alice',
      draw_revision: 1,
    });

    const ownAccept = await sendDecision({
      server: h1.server,
      identity: 'alice',
      id: 'own-accept',
      ts: h1.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'accept-draw',
        spaceId: 'alice-space',
      }),
    });
    expect(rejectedCode(ownAccept)).toBe('CHESS_OWN_DRAW_OFFER');

    const decline = await sendDecision({
      server: h1.server,
      identity: 'bob',
      id: 'bob-decline',
      ts: h1.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'decline-draw',
        spaceId: 'alice-space',
      }),
    });
    expect(hasCommitted(decline)).toBe(true);
    expect(matchRoomGame(h1.server.getCommittedState())).toMatchObject({
      revision: 0,
      draw_offer_by: '',
      draw_revision: 2,
    });

    const abort = await sendDecision({
      server: h1.server,
      identity: 'bob',
      id: 'opening-abort',
      ts: h1.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'abort',
        spaceId: 'alice-space',
      }),
    });
    expect(hasCommitted(abort)).toBe(true);
    expect(matchRoomGame(h1.server.getCommittedState())).toMatchObject({
      outcome: 'aborted',
      reason: 'abort',
      revision: 1,
    });
  } finally {
    h1.server.dispose();
  }

  const flagged = makeSeededGame({
    turn: 'alice',
    white_ms: 1_000,
    clock_at_ms: 1_000,
  });
  const h2 = await openControlledServer(flagged, async () =>
    spaceStateFor({ host: 'bob', seats: ['alice', 'bob'] })
  );
  try {
    h2.time.clock.advance(5_000);
    const lateResign = await sendDecision({
      server: h2.server,
      identity: 'bob',
      id: 'bob-late-resign',
      ts: h2.time.clock.now(),
      payload: SubmitMatchDecision({
        gameId: GAME_ID,
        kind: 'resign',
        spaceId: 'bob-space',
      }),
    });
    expect(hasCommitted(lateResign)).toBe(true);
    expect(matchRoomGame(h2.server.getCommittedState())).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
      revision: 3,
    });
  } finally {
    h2.server.dispose();
  }
});

test('immediate client disconnect right after WS resign still persists and settles via upkeep and reconcile', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, 'chess-dc-resign-1');
  try {
    const spaceState = spaceStateFor({
      host: 'alice',
      seats: ['alice', 'bob'],
      controls: { alice: ALICE_CONTROL, bob: BOB_CONTROL },
      initialized: ['alice', 'bob'],
    });
    const rules = createTurnGames([MINI_CHESS.registration]);
    const serverWithRooms = new RoomServer<RoomState, Message, Message, string>(
      {
        topic: f.topic,
        module: simulationMatchRoom(rules),
        storage: f.storage,
        ...f.time,
        authorize: createSpaceRoomAuthorizer([MINI_CHESS]),
        readRoom: async () => spaceState,
      }
    );
    await serverWithRooms.ready;
    try {
      for (const step of [
        { who: 'alice', revision: 0, uci: 'f2f3' },
        { who: 'bob', revision: 1, uci: 'e7e5' },
      ]) {
        const res = await sendDecision({
          server: serverWithRooms,
          identity: step.who,
          id: `move-${step.revision}`,
          ts: f.time.clock.now(),
          payload: SubmitMatchMove({
            gameId: 'chess-dc-resign-1',
            revision: step.revision,
            uci: step.uci,
          }),
        });
        expect(hasCommitted(res)).toBe(true);
      }

      const alicePeer = serverWithRooms.attach({
        id: 'alice-disconnecting',
        actor: { id: 'alice', clientId: ALICE_CONTROL.clientId },
        grants: ALL_GRANTS,
        send: () => undefined,
      });
      const sent = alicePeer.receive({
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
      await sent;
      alicePeer.close();
      expect(
        matchRoomGame(serverWithRooms.getCommittedState())
      ).toMatchObject({
        outcome: 'black',
        reason: 'resignation',
        revision: 3,
      });
      serverWithRooms.dispose();
      const restarted = await f.coldRestart();
      expect(matchRoomGame(restarted.getCommittedState())).toMatchObject({
        outcome: 'black',
        reason: 'resignation',
        revision: 3,
      });

      const prepared = await prepareSettleDueGame(
        f.db,
        { gameId: 'chess-dc-resign-1', nowMs: f.time.clock.now() },
        rules,
        f.env.rooms
      );
      expect(prepared.kind).toBe('room-synced');
      await f.db.transaction((tx) =>
        settleDueGame(
          tx,
          {
            gameId: 'chess-dc-resign-1',
            nowMs: f.time.clock.now(),
            serverNow: () => new Date(f.time.clock.now()),
            createId: f.env.createId,
            prepared,
          },
          rules,
          f.env.rooms
        )
      );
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

      await f.db.transaction((tx) =>
        reconcileLiveGames(
          { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
          'after-resign'
        )
      );
      expect(
        (await new MultiplayerGameRepository(f.db).byId('chess-dc-resign-1'))
          ?.outcome
      ).toBe('black');
    } finally {
      serverWithRooms.dispose();
    }
  } finally {
    await f.dispose();
  }
});

test('disconnecting during async readRoom before commit drops the resign and keeps the game ongoing', async () => {
  const seeded = makeSeededGame();
  const midReadStarted = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<RoomState>();
  const h = await openControlledServer(seeded, () => {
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
