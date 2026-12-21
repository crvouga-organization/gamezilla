import { expect, test } from 'bun:test';
import { confirmGameSessionChoice } from '@libs/game-session-client-ts/confirm-game-session-choice';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import type { GameSessionChoice } from '@libs/game-session-shared-ts/game-session-choice';
import { PlayGameSessionBot } from '@libs/game-session-shared-ts/game-session-commands';
import { prepareLocalGameSessionCommand } from '@libs/game-session-shared-ts/game-session-local';
import {
  type GameSession,
  GameSessionsAttr,
} from '@libs/game-session-shared-ts/game-session-state';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import { RoomClient } from '@pkgs/room-root-client-ts/room-client';
import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@pkgs/room-root-shared-ts/builtin';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import {
  createTurnGames,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';

const GOAL_PLY = 3;
const ZERO_COUNTS = {
  httpFetches: 0,
  webSocketOpens: 0,
  webSocketSends: 0,
  planetScaleQueries: 0,
} as const;

function parseStep(position: string): { ply: number; turn: GameSide } | null {
  const match = /^step:(\d+):(white|black)$/.exec(position);
  if (match === null) return null;
  const ply = Number(match[1]);
  const turn = match[2] === 'white' ? 'white' : 'black';
  return Number.isSafeInteger(ply) && ply >= 0 && ply <= GOAL_PLY
    ? { ply, turn }
    : null;
}

function encodeStep(ply: number): string {
  const turn: GameSide = ply % 2 === 0 ? 'white' : 'black';
  return `step:${String(ply)}:${turn}`;
}

function nextStepMove(position: string): string | null {
  const parsed = parseStep(position);
  if (parsed === null || parsed.ply >= GOAL_PLY) return null;
  return `step-${String(parsed.ply + 1)}`;
}

const localStepDuel = defineGame({
  rules: {
    id: 'local-step-duel',
    initial: () => encodeStep(0),
    recognizes: (position) => parseStep(position) !== null,
    play: (position, action, history) => {
      const parsed = parseStep(position);
      if (parsed === null || parsed.ply >= GOAL_PLY) return null;
      const nextPly = parsed.ply + 1;
      if (action !== `step-${String(nextPly)}`) return null;
      const nextTurn: GameSide = nextPly % 2 === 0 ? 'white' : 'black';
      return {
        position: encodeStep(nextPly),
        history: `${history} ${action}`.trim(),
        turn: nextTurn,
        label: action,
        winner: nextPly === GOAL_PLY ? 'white' : null,
        reason: nextPly === GOAL_PLY ? 'goal reached' : null,
      };
    },
    replay: (_actions, ply) => encodeStep(Math.min(Math.max(0, ply), GOAL_PLY)),
    legal: (position) => {
      const next = nextStepMove(position);
      return next === null ? [] : [next];
    },
    canWin: () => true,
    moves: (_position, _history, actions) =>
      actions.map((action, index) => ({
        action,
        label: action,
        before: encodeStep(index),
        after: encodeStep(index + 1),
      })),
  },
  capabilities: {
    'vs-human': { localPlayers: true },
    'vs-bot': {
      bots: {
        difficulties: ['easy'],
        choose: (position) => nextStepMove(position),
      },
    },
  },
  turnAutomation: {
    choose: (position) => nextStepMove(position),
    perform: () => Promise.resolve(undefined),
  },
});

type BoundaryCounts = {
  httpFetches: number;
  webSocketOpens: number;
  webSocketSends: number;
  planetScaleQueries: number;
};

type StrictSqlSpy = {
  readonly query: () => Promise<never>;
  readonly run: () => Promise<never>;
  readonly transaction: () => Promise<never>;
};

function createStrictTransport(counts: BoundaryCounts): ClientTransport {
  return {
    isConnected: false,
    connect: () => undefined,
    sendJson: () => {
      counts.webSocketSends += 1;
      throw new Error('unexpected WebSocket send during local gameplay');
    },
    subscribe: () => () => undefined,
    onHandlers: () => () => undefined,
    destroy: () => undefined,
  };
}

function createStrictSqlSpy(counts: BoundaryCounts): StrictSqlSpy {
  const rejectWith = (kind: string) => () => {
    counts.planetScaleQueries += 1;
    return Promise.reject(
      new Error(`unexpected PlanetScale ${kind} during local gameplay`)
    );
  };
  return {
    query: rejectWith('query'),
    run: rejectWith('write'),
    transaction: rejectWith('transaction'),
  };
}

function createStrictBoundaries() {
  const counts: BoundaryCounts = { ...ZERO_COUNTS };
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;
  const fetchSpy = Object.assign(
    () => {
      counts.httpFetches += 1;
      return Promise.reject(
        new Error('unexpected HTTP fetch during local gameplay')
      );
    },
    { preconnect: originalFetch.preconnect }
  );
  class ThrowingWebSocket {
    constructor() {
      counts.webSocketOpens += 1;
      throw new Error('unexpected WebSocket open during local gameplay');
    }
  }
  Reflect.set(globalThis, 'fetch', fetchSpy);
  Reflect.set(globalThis, 'WebSocket', ThrowingWebSocket);
  const restore = () => {
    Reflect.set(globalThis, 'fetch', originalFetch);
    Reflect.set(globalThis, 'WebSocket', originalWebSocket);
  };
  return {
    counts,
    transport: createStrictTransport(counts),
    planetScaleSql: createStrictSqlSpy(counts),
    restore,
  };
}

function createLocalSpaceModule(now: () => number) {
  const base = createSpaceModule(
    assertRoomModuleName('space'),
    [localStepDuel],
    { now, random: () => 0, authority: false }
  );
  return {
    ...base,
    initial: () => ({
      ...base.initial(),
      ...GamesRoomAttr.selected(localStepDuel.id),
      ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-10-24' } }),
    }),
  };
}

async function openLocalGameplayRig() {
  const time = createHarnessClock();
  const boundaries = createStrictBoundaries();
  const rules = createTurnGames([localStepDuel.registration]);
  let nextId = 0;
  const room = await RoomClient.open({
    topic: 'space:local-zero-cost',
    module: createLocalSpaceModule(time.clock.now),
    storage: new InMemoryClientStorage(),
    transport: boundaries.transport,
    identity: 'alice',
    ...time,
    createId: () => `local-cmd-${String(++nextId)}`,
    effectHandlers: [
      {
        apply: (effect) =>
          ScheduleEffect.is(effect) || CancelScheduleEffect.is(effect),
      },
    ],
    onError: (err) => {
      throw err instanceof Error ? err : new Error(String(err.type));
    },
  });
  const confirm = (choice: GameSessionChoice) =>
    confirmGameSessionChoice(
      {
        room,
        timers: time.timers,
        clock: time.clock,
        mayRunLocally: () => true,
        pending: new Set(),
        rules,
        actor: 'alice',
        prepare: (state, payload) =>
          prepareLocalGameSessionCommand(
            state,
            payload,
            { at: Math.floor(time.clock.now()), random: () => 0 },
            rules
          ),
      },
      choice
    );
  const current = (): GameSession => {
    const game = GameSessionsAttr.from(room.state.read()).current;
    if (game === null) throw new Error('local game session is missing');
    return game;
  };
  const close = () => {
    room.close();
    boundaries.restore();
  };
  return { ...time, boundaries, room, rules, confirm, current, close };
}

type LocalRig = Awaited<ReturnType<typeof openLocalGameplayRig>>;

async function startLocalSession(
  rig: LocalRig,
  mode: 'vs-human' | 'vs-bot'
): Promise<GameSession> {
  await rig.confirm({
    operation: 'create',
    mode,
    game: localStepDuel.id,
    gameId: null,
    revision: 0,
  });
  if (mode === 'vs-human') {
    const created = rig.current();
    await rig.confirm({
      operation: 'local',
      side: 'black',
      gameId: created.id,
      revision: created.revision,
    });
  }
  const seated = rig.current();
  await rig.confirm({
    operation: 'ready',
    gameId: seated.id,
    revision: seated.revision,
  });
  const ready = rig.current();
  await rig.confirm({
    operation: 'start',
    gameId: ready.id,
    revision: ready.revision,
  });
  return rig.current();
}

async function runLocalBotTurn(rig: LocalRig, ply: number): Promise<void> {
  const active = rig.current();
  rig.clock.advance(250);
  const botCommand = prepareLocalGameSessionCommand(
    rig.room.state.read(),
    PlayGameSessionBot({
      gameId: active.id,
      revision: active.revision,
      ply,
      side: 'black',
    }),
    { at: Math.floor(rig.clock.now()), random: () => 0 },
    rig.rules
  );
  const receipt = rig.room.command(botCommand);
  expect(receipt.id).not.toBeNull();
  await rig.room.persistence.flush();
}

test('pass-and-play local gameplay completes full lifecycle with 0 fetches, 0 WebSocket sends, and 0 PlanetScale queries', async () => {
  const rig = await openLocalGameplayRig();
  try {
    await startLocalSession(rig, 'vs-human');
    for (let ply = 0; ply < GOAL_PLY; ply++) {
      rig.clock.advance(500);
      const active = rig.current();
      await rig.confirm({
        operation: 'move',
        uci: `step-${String(ply + 1)}`,
        ply,
        gameId: active.id,
        revision: active.revision,
      });
    }
    const finished = rig.current();
    expect(finished.status).toBe('completed');
    expect(finished.outcome).toBe('white wins by goal reached');
    expect(finished.moves.map((move) => move.uci)).toEqual([
      'step-1',
      'step-2',
      'step-3',
    ]);
    await rig.confirm({
      operation: 'rematch',
      gameId: finished.id,
      revision: finished.revision,
    });
    expect(rig.current().status).toBe('configuring');
    expect(rig.boundaries.counts).toEqual(ZERO_COUNTS);
  } finally {
    rig.close();
  }
});

test('solo vs-bot local gameplay runs human and bot turns with 0 fetches, 0 WebSocket sends, and 0 PlanetScale queries', async () => {
  const rig = await openLocalGameplayRig();
  try {
    const started = await startLocalSession(rig, 'vs-bot');
    await rig.confirm({
      operation: 'move',
      uci: 'step-1',
      ply: 0,
      gameId: started.id,
      revision: started.revision,
    });
    await runLocalBotTurn(rig, 1);
    const afterBot = rig.current();
    expect(afterBot.moves.map((move) => move.uci)).toEqual([
      'step-1',
      'step-2',
    ]);
    await rig.confirm({
      operation: 'move',
      uci: 'step-3',
      ply: 2,
      gameId: afterBot.id,
      revision: afterBot.revision,
    });
    expect(rig.current().status).toBe('completed');
    expect(rig.current().outcome).toBe('white wins by goal reached');
    expect(rig.boundaries.counts).toEqual(ZERO_COUNTS);
  } finally {
    rig.close();
  }
});

test('strict boundary spies fail loudly when invoked and refuse remote-only operations offline without network calls', async () => {
  const rig = await openLocalGameplayRig();
  try {
    await rig.confirm({
      operation: 'create',
      mode: 'vs-human',
      game: localStepDuel.id,
      gameId: null,
      revision: 0,
    });
    const created = rig.current();
    await expect(
      rig.confirm({
        operation: 'invite',
        side: 'black',
        person: 'bob',
        gameId: created.id,
        revision: created.revision,
      })
    ).rejects.toThrow('connection needed');
    expect(rig.boundaries.counts).toEqual(ZERO_COUNTS);
    await expect(globalThis.fetch('https://example.invalid')).rejects.toThrow(
      'unexpected HTTP fetch'
    );
    expect(() => rig.boundaries.transport.sendJson({ kind: 'ping' })).toThrow(
      'unexpected WebSocket send'
    );
    await expect(rig.boundaries.planetScaleSql.query()).rejects.toThrow(
      'unexpected PlanetScale query'
    );
    expect(rig.boundaries.counts).toEqual({
      httpFetches: 1,
      webSocketOpens: 0,
      webSocketSends: 1,
      planetScaleQueries: 1,
    });
  } finally {
    rig.close();
  }
});
