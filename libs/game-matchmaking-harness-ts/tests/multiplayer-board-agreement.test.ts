import { expect, test } from 'bun:test';
import { sameBoards } from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { MATCH_GAME_KEY } from '@libs/game-matchmaking-shared-ts/match-room';
import type { ProductHarness } from '@libs/harness-ts/harness';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { fakeOpenHarness } from './fake-open-harness';
import { partialProductHarness } from './partial-harness-fixture';

const game = {
  id: 'match',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'live-position',
  pgn: '',
  revision: 0,
  paused_at_ms: null,
  turn: '',
  outcome: 'black',
  reason: 'resignation',
};
const ongoing = { ...game, outcome: 'ongoing', reason: null };

function device(name: string, copy: typeof game | typeof ongoing) {
  return {
    sessionToken: () => null,
    memberId: () => name,
    currentPath: () => `/space/${name}-space`,
    localSql: () => ({
      query: async (q: { strings: readonly string[] }) =>
        q.strings.join('').includes('sync_engine_push_applied')
          ? [{ topic: `user:${name}`, last_push_seq: '7' }]
          : [copy],
    }),
    ui: {
      get: () => ({ layout: async () => null }),
      snapshotHtml: async () =>
        '<div data-testid="multiplayer-game" data-game-id="match" data-outcome="black" data-revision="0"></div>',
    },
  };
}

function worldOver(
  surface: ProductHarness,
  memo: Map<string, unknown>
): HarnessWorld {
  const open = fakeOpenHarness({
    surface,
    dispose: async () => undefined,
  });
  const read: HarnessWorld['s']['read'] = async (read, ...args) =>
    read(surface, ...args);
  const until: HarnessWorld['s']['until'] = async (read, opts) => {
    const value = await read(surface);
    const agreed = opts?.pred === undefined ? Boolean(value) : opts.pred(value);
    if (agreed) return value;
    throw new Error('until: predicate not met within 5000ms');
  };
  return {
    memo,
    calls: [],
    ctx: {
      packageName: 'game-matchmaking-harness-ts',
      featureUri: 'multiplayer-board-agreement.test.ts',
      featureName: 'multiplayer board agreement',
      scenarioName: 'failed winner read',
      scenarioLine: 41,
      tags: [],
      testId: 'matched-winner-read-loses-device-state',
    },
    s: { ...open, read, until },
  };
}

// regression: matched-winner-read-loses-device-state
test('after Alice resigns, a failed winner read identifies each device, the displayed boards, and the stored and live result', async () => {
  const harness = partialProductHarness({
    actors: new Map([
      ['alice', device('alice', ongoing)],
      ['bob', device('bob', game)],
    ]),
    harness: {
      client: async () => ({}),
      serverSql: {
        sqlClient: {
          query: async (q: { strings: readonly string[] }) =>
            q.strings.join('').includes('sync_engine_topic_seq')
              ? [{ topic: 'user:alice', n: 8 }]
              : [game],
        },
      },
      roomNode: {
        services: { read: async () => ({ [MATCH_GAME_KEY]: game }) },
      },
    },
  });
  const world = worldOver(harness, new Map([['multiplayer:game', game]]));
  const failure = await sameBoards(
    world,
    'alice',
    'bob',
    (g) => g.outcome === 'black'
  ).then(
    () => 'unexpected agreement',
    (error: Error) => error.message
  );
  for (const detail of [
    '5000ms',
    'alice.local=match@0:ongoing',
    'bob.local=match@0:black/resignation',
    'different=outcome,reason',
    'alice.pushFloor/allocated=user=7/8',
    'alice.screen=match@0:black',
    'bob.screen=match@0:black',
    'server=match@0:black/resignation',
    'room=match@0:black/resignation',
  ])
    expect(failure).toContain(detail);
});

function deviceShowing(name: string, revision: number) {
  return {
    ...device(name, ongoing),
    network: { isOffline: () => false },
    ui: {
      get: () => ({ layout: async () => null }),
      snapshotHtml: async () =>
        `<div data-testid="multiplayer-game" data-game-id="match" data-outcome="ongoing" data-revision="${revision}"></div>`,
    },
  };
}

test('sameBoards agrees on ongoing room moves once both screens display the room revision', async () => {
  const roomOngoing = {
    ...ongoing,
    revision: 1,
    fen: 'live-position-after-e4',
    pgn: '1. e4',
    draw_offer_by: 'alice',
  };
  const harness = partialProductHarness({
    actors: new Map([
      ['alice', deviceShowing('alice', 1)],
      ['bob', deviceShowing('bob', 1)],
    ]),
    harness: {
      client: async () => ({}),
      roomNode: {
        services: { read: async () => ({ [MATCH_GAME_KEY]: roomOngoing }) },
      },
    },
  });
  const world = worldOver(harness, new Map([['multiplayer:game', ongoing]]));
  const agreed = await sameBoards(
    world,
    'alice',
    'bob',
    (g) =>
      g.revision === 1 && g.outcome === 'ongoing' && g.draw_offer_by === 'alice'
  );
  expect(agreed.revision).toBe(1);
  expect(agreed.fen).toBe('live-position-after-e4');
  expect(agreed.draw_offer_by).toBe('alice');
});

// regression: live-game-read-mixes-room-and-device
test('while a live game moves on in its room, the boards are what each device keeps, also after Alice loses the connection', async () => {
  const roomRunning = {
    ...ongoing,
    revision: 5,
    fen: 'live-position-five-steps-on',
    execution: {
      epoch: 'match:1',
      generation: 1,
      inputGeneration: 1,
      tick: 300,
      acknowledged: {},
      phase: 'running',
      started: true,
      missing: [],
      expiresAt: null,
    },
  };
  const harness = partialProductHarness({
    actors: new Map([
      [
        'alice',
        { ...deviceShowing('alice', 5), network: { isOffline: () => true } },
      ],
      ['bob', deviceShowing('bob', 5)],
    ]),
    harness: {
      client: async () => ({}),
      roomNode: {
        services: { read: async () => ({ [MATCH_GAME_KEY]: roomRunning }) },
      },
    },
  });
  const world = worldOver(harness, new Map([['multiplayer:game', ongoing]]));
  const agreed = await sameBoards(
    world,
    'alice',
    'bob',
    (g) => g.outcome === 'ongoing'
  );
  expect<unknown>(agreed).toEqual(ongoing);
});
