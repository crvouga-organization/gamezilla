import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import {
  createScheduleEffectHandler,
  fireDueSchedules,
  ScheduleRuntime,
} from '@platform/room-shared/schedule-runtime';
import {
  assertRoomModuleName,
  type RoomState,
} from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
  EndGameSessionOnTime,
  EndLocalGameSessionOnTime,
} from '@product/game-session-shared/game-session-commands';
import { gameSessionEffects } from '@product/game-session-shared/game-session-effects';
import { GAME_SESSION_GRANT_KEYS } from '@product/game-session-shared/game-session-permissions';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@product/spaces-device-shared/space-device-state';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { fourSeatRoom, PEOPLE } from './four-seat-room';
import { rules as raceRules } from './reference-game';

const START_MS = 1_700_000_000_000;
const RACE_RULES = createTurnGames([
  { rules: raceRules, capabilities: { 'vs-human': {} } },
]);

function spaceModuleForClockTest() {
  const definition = defineGame({
    rules: raceRules,
    capabilities: { 'vs-human': { localPlayers: true } },
    turnAutomation: { choose: () => 'advance-token', perform: async () => {} },
  });
  const module = createSpaceModule(
    assertRoomModuleName('lazy-clock'),
    [definition],
    { now: () => START_MS, random: () => 0, authority: true }
  );
  const seeded = {
    ...module.initial(),
    ...GamesRoomAttr.selected(raceRules.id),
    ...SpaceMembersRoomAttr.seats({
      alice: { joinedAt: '2026-12-31' },
      bob: { joinedAt: '2026-12-31' },
    }),
    ...SpaceDeviceControlAttr.controls({
      alice: { clientId: 'c-alice', token: initialSpaceDeviceToken('c-alice') },
      bob: { clientId: 'c-bob', token: initialSpaceDeviceToken('c-bob') },
    }),
  };
  return { ...module, initial: () => seeded };
}

function attachPeople(
  server: RoomServer<RoomState, Message, Message, string>,
  frames: ServerToClientWire[],
  bobFrames: ServerToClientWire[]
) {
  const record = (target: ServerToClientWire[]) => (frame: unknown) => {
    const parsed = parseServerToClientWire(frame);
    if (parsed !== null) target.push(parsed);
  };
  const grants = [
    PERMISSION.spacesRunRoom,
    PERMISSION.spacesParticipate,
    ...GAME_SESSION_GRANT_KEYS,
  ];
  return {
    alice: server.attach({
      id: 'conn-alice',
      actor: { id: 'alice', clientId: 'c-alice' },
      grants,
      send: record(frames),
    }),
    bob: server.attach({
      id: 'conn-bob',
      actor: { id: 'bob', clientId: 'c-bob' },
      grants,
      send: record(bobFrames),
    }),
  };
}

async function openTrackedSpaceRoom(startMs = START_MS) {
  const { clock } = createHarnessClock({ startMs });
  const storage = new InMemoryRoomStorage();
  const armHistory: (number | null)[] = [];
  const runtime = new ScheduleRuntime({
    arm: (at) => void armHistory.push(at),
  });
  let seq = 0;
  const createId = () => `id-${String((seq += 1))}`;
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: 'space:lazy-clock',
    module: spaceModuleForClockTest(),
    storage,
    clock,
    effectHandlers: [createScheduleEffectHandler({ runtime, createId })],
  });
  await server.ready;
  const frames: ServerToClientWire[] = [];
  const bobFrames: ServerToClientWire[] = [];
  const peers = attachPeople(server, frames, bobFrames);
  const send = (actor: 'alice' | 'bob', command: Message, ts = clock.now()) => {
    const clientId = `c-${actor}`;
    return peers[actor].receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: createId(),
      ts,
      payload: SpaceDeviceCommand({
        clientId,
        token: initialSpaceDeviceToken(clientId),
        command,
      }),
    });
  };
  const current = () =>
    present(GameSessionsAttr.from(server.getCommittedState()).current, 'game');
  const fireDue = () =>
    fireDueSchedules({
      runtime,
      createId,
      ctx: {
        topic: server.topic,
        clock,
        now: clock.now(),
        injectCommand: (cmd) => server.injectCommand(cmd),
      },
    });
  return {
    server,
    storage,
    clock,
    runtime,
    armHistory,
    frames,
    bobFrames,
    send,
    current,
    fireDue,
  };
}

async function startTimedTwoPlayer(
  room: Awaited<ReturnType<typeof openTrackedSpaceRoom>>
) {
  await room.send(
    'alice',
    ChangeGameSession({
      operation: 'create',
      mode: 'vs-human',
      gameId: null,
      revision: 0,
    })
  );
  expect(room.frames.filter((f) => f.kind === 'rejected')).toEqual([]);
  const created = room.current();
  await room.send(
    'bob',
    ChangeGameSession({
      operation: 'claim',
      side: 'black',
      gameId: created.id,
      revision: created.revision,
    })
  );
  for (const actor of ['alice', 'bob'] as const) {
    const g = room.current();
    await room.send(
      actor,
      ChangeGameSession({
        operation: 'clock',
        minutes: 1,
        increment: 0,
        gameId: g.id,
        revision: g.revision,
      })
    );
  }
  for (const actor of ['alice', 'bob'] as const) {
    const g = room.current();
    await room.send(
      actor,
      ChangeGameSession({
        operation: 'ready',
        gameId: g.id,
        revision: g.revision,
      })
    );
  }
  const ready = room.current();
  await room.send(
    'alice',
    ChangeGameSession({
      operation: 'start',
      gameId: ready.id,
      revision: ready.revision,
    })
  );
}

test('active timed moves replace the clock schedule in place without redundant cancels', () => {
  const room = fourSeatRoom();
  room.fill();
  room.send('alice', { operation: 'clock', minutes: 1, increment: 0 });
  for (const person of PEOPLE) room.send(person, { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }, START_MS).ok).toBe(true);
  const move = room.send(
    'alice',
    { operation: 'move', uci: 'advance', ply: 0 },
    START_MS + 2_000
  );
  expect(move.ok).toBe(true);
  const effects = move.ok ? (move.effects ?? []) : [];
  expect(
    effects.filter(
      (effect) =>
        CancelScheduleEffect.is(effect) &&
        effect.payload.id === 'chess-custom:clock'
    )
  ).toEqual([]);
  expect(
    effects.filter(
      (effect) =>
        ScheduleEffect.is(effect) && effect.payload.id === 'chess-custom:clock'
    )
  ).toHaveLength(1);
  expect(
    gameSessionEffects(null, RACE_RULES).filter(CancelScheduleEffect.is)
  ).toHaveLength(2);
});

async function assertNoopClockWake(
  room: Awaited<ReturnType<typeof openTrackedSpaceRoom>>,
  id: string,
  gameId: string,
  ply: number
): Promise<void> {
  const before = await room.storage.getLastSeq(room.server.topic);
  room.frames.length = 0;
  await room.server.injectCommand({
    id,
    identity: ROOM_SCHEDULER_IDENTITY,
    payload: EndGameSessionOnTime({ gameId, ply, side: 'white' }),
  });
  expect(await room.storage.getLastSeq(room.server.topic)).toBe(before);
  expect(room.frames).toEqual([]);
}

test('active timed moves never clear the armed alarm to null, and stale/early wakes write zero rows or broadcasts', async () => {
  const room = await openTrackedSpaceRoom();
  try {
    await startTimedTwoPlayer(room);
    const started = room.current();
    expect(room.armHistory.at(-1)).toBe(START_MS + 60_000);
    room.armHistory.length = 0;

    for (const [actor, ply] of [
      ['alice', 0],
      ['bob', 1],
    ] as const) {
      room.clock.advance(5_000);
      await room.send(
        actor,
        ChangeGameSession({
          operation: 'move',
          uci: 'advance-token',
          ply,
          gameId: started.id,
          revision: room.current().revision,
        })
      );
    }
    expect(room.armHistory.filter((at) => at === null)).toEqual([]);

    await assertNoopClockWake(room, 'stale-0', started.id, 0);
    await assertNoopClockWake(room, 'early-2', started.id, 2);
    expect(room.runtime.earliestAt()).toBe(START_MS + 65_000);

    await room.server.setAvailability(false);
    await assertNoopClockWake(room, 'paused-wake', started.id, 2);
  } finally {
    room.server.dispose();
  }
});

test('dual disconnect settles flag-out at exact deadline when no moves or claims arrive', async () => {
  const room = await openTrackedSpaceRoom();
  try {
    await startTimedTwoPlayer(room);
    const started = room.current();
    room.clock.advance(4_000);
    await room.send(
      'alice',
      ChangeGameSession({
        operation: 'move',
        uci: 'advance-token',
        ply: 0,
        gameId: started.id,
        revision: room.current().revision,
      })
    );
    const exactFlagAt = START_MS + 64_000;
    expect(room.runtime.earliestAt()).toBe(exactFlagAt);
    room.server.detach('conn-alice');
    room.server.detach('conn-bob');
    room.clock.set(exactFlagAt + 15_000);
    await room.fireDue();
    expect(room.current()).toMatchObject({
      status: 'completed',
      outcome: 'white wins on time',
      endedAt: exactFlagAt,
      remaining: { white: 56_000, black: 0, red: 60_000, blue: 60_000 },
    });
  } finally {
    room.server.dispose();
  }
});

test('hostile client cannot forge wakes or backdate a late move past flag', async () => {
  const room = await openTrackedSpaceRoom();
  try {
    await startTimedTwoPlayer(room);
    const started = room.current();
    const exactFlagAt = START_MS + 60_000;
    for (const forged of [
      EndGameSessionOnTime({ gameId: started.id, ply: 0, side: 'white' }),
      EndLocalGameSessionOnTime({
        gameId: started.id,
        ply: 0,
        side: 'white',
        at: START_MS + 90_000,
      }),
      ChangeLocalGameSession({
        at: START_MS + 1,
        choice: {
          operation: 'move',
          uci: 'advance-token',
          ply: 0,
          gameId: started.id,
          revision: started.revision,
        },
      }),
    ]) {
      room.bobFrames.length = 0;
      await room.send('bob', forged, START_MS + 90_000);
      expect(room.bobFrames.some((frame) => frame.kind === 'rejected')).toBe(
        true
      );
      expect(room.current().status).toBe('active');
    }

    room.clock.set(exactFlagAt + 5_000);
    await room.send(
      'alice',
      ChangeGameSession({
        operation: 'move',
        uci: 'advance-token',
        ply: 0,
        gameId: started.id,
        revision: started.revision,
      }),
      START_MS + 1
    );
    expect(room.current()).toMatchObject({
      status: 'completed',
      outcome: 'black wins on time',
      endedAt: exactFlagAt,
      moves: [],
      remaining: { white: 0, black: 60_000, red: 60_000, blue: 60_000 },
    });
  } finally {
    room.server.dispose();
  }
});
