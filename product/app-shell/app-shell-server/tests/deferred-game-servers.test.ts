import { expect, test } from 'bun:test';
import { TURN_GAMES } from '@libs/game-catalog-shared-ts/turn-games';
import { offeredMatchChoices } from '@libs/game-matchmaking-shared-ts/match-choice';
import { MultiplayerGameChanged } from '@libs/game-matchmaking-shared-ts/match-room';
import { OpponentRequested } from '@libs/game-matchmaking-shared-ts/opponent-requested';
import { matchSpeedOf } from '@libs/game-matchmaking-shared-ts/profile-match-standings';
import { createMatchControlCatalog } from '@libs/game-session-server-ts/match-control-catalog';
import { appSubServers } from '@libs/runtime-server-ts/app-sub-servers';
import {
  APP_ACCOUNT_PRIVACY,
  type AppSubServerDeps,
  appSubServerCore,
} from '@libs/runtime-server-ts/app-sub-servers-core';
import {
  createDeferredGameServers,
  DEFERRED_FOREGROUND_OUTBOX_TYPES,
} from '@libs/runtime-server-ts/deferred-game-servers';
import { SHIPPED_MATCH_CONTROLS } from '@libs/runtime-server-ts/shipped-match-controls';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import {
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';
import { flattenSubs } from '@libs/sub-shared-ts/flatten';
import type { SubServer } from '@libs/sub-shared-ts/server';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';

function unavailable(): never {
  throw new Error('room called while comparing game runners');
}

const rooms: RoomServicePort = {
  read: unavailable,
  hasAuthority: unavailable,
  setAvailability: unavailable,
  send: unavailable,
  disconnect: unavailable,
  sendAndDisconnect: unavailable,
  eraseIdentity: unavailable,
};

function contractNames(
  servers: readonly SubServer[],
  kind: 'runners' | 'executors'
): string[] {
  return servers
    .flatMap((server) =>
      kind === 'runners'
        ? (server.queryRunners ?? []).map((runner) => runner.contract.name)
        : (server.mutationExecutors ?? []).map(
            (executor) => executor.contract.name
          )
    )
    .sort();
}

function omitted(full: readonly string[], core: readonly string[]): string[] {
  const present = new Set(core);
  return full.filter((name) => !present.has(name));
}

test('deferred runners cover the game results core servers omit', () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  const full = flattenSubs(appSubServers(deps), 'full');
  const parts = appSubServerCore(deps);
  const core = flattenSubs([...parts.beforeGames, ...parts.afterGames], 'core');
  const deferred = createDeferredGameServers(deps);
  const stub = [deferred.server];
  expect(
    omitted(contractNames(full, 'runners'), contractNames(core, 'runners'))
  ).toEqual(contractNames(stub, 'runners'));
  expect(
    omitted(contractNames(full, 'executors'), contractNames(core, 'executors'))
  ).toEqual(contractNames(stub, 'executors'));
});

test('deferred pubsub topics cover the game topics core servers omit', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  const full = flattenSubs(appSubServers(deps), 'full');
  const parts = appSubServerCore(deps);
  const core = flattenSubs([...parts.beforeGames, ...parts.afterGames], 'core');
  const deferred = createDeferredGameServers(deps);
  const ctx = {
    actorId: 'actor-1',
    deviceId: 'device-1',
    accountId: null,
    db: {
      connect: unavailable,
      disconnect: unavailable,
      query: unavailable,
      run: unavailable,
      prepare: unavailable,
      transaction: unavailable,
    },
    nowMs: 0,
  };
  const coreNames = new Set(core.map((server) => server.name));
  const omittedServers = full.filter((server) => !coreNames.has(server.name));
  const omittedTopics = [
    ...new Set(
      (
        await Promise.all(
          omittedServers.map((server) =>
            server.pubsubTopics === undefined ? [] : server.pubsubTopics(ctx)
          )
        )
      ).flat()
    ),
  ].sort();
  const deferredTopics = [
    ...new Set(
      deferred.server.pubsubTopics === undefined
        ? []
        : await deferred.server.pubsubTopics(ctx)
    ),
  ].sort();
  expect(deferredTopics).toEqual(omittedTopics);
});

test('server account privacy matches the full app contributions', () => {
  expect(APP_ACCOUNT_PRIVACY).toHaveLength(APP.accountPrivacy.length);
  for (const [index, contribution] of APP.accountPrivacy.entries()) {
    expect(APP_ACCOUNT_PRIVACY[index]).toBe(contribution);
  }
});

test('cold outbox registry and telemetry cover every game consumer lazily without loading app-sub-servers on scheduled rounds', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  const full = composeSubServers(appSubServers(deps));
  const parts = appSubServerCore(deps);
  let moduleLoads = 0;
  const deferred = createDeferredGameServers(deps, {
    loadModule: async () => {
      moduleLoads += 1;
      return import('@libs/runtime-server-ts/app-sub-servers');
    },
  });
  const cold = composeSubServers([
    ...parts.beforeGames,
    deferred.server,
    ...parts.afterGames,
  ]);
  deferred.attach(cold.outboxConsumers, () => undefined);

  const shape = (registry: OutboxConsumerRegistry) =>
    registry
      .all()
      .map((consumer) => ({
        id: consumer.id,
        type: consumer.on.type,
        delivery: consumer.delivery ?? null,
        writesNothing: consumer.writesNothing === true,
        recurEveryMs: consumer.recurEveryMs ?? null,
        hasPrepare: consumer.prepareAndBind !== undefined,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

  expect(shape(cold.outboxConsumers)).toEqual(shape(full.outboxConsumers));
  expect(
    (cold.telemetryEvents ?? []).map((event) => event.contract.name).sort()
  ).toEqual(
    (full.telemetryEvents ?? []).map((event) => event.contract.name).sort()
  );
  expect(moduleLoads).toBe(0);

  await deferred.prepare([
    spaceRoomJoined.type,
    spaceRoomMembershipChanged.type,
    MultiplayerGameChanged.type,
  ]);
  await deferred.prepare();
  expect(moduleLoads).toBe(0);

  expect([...DEFERRED_FOREGROUND_OUTBOX_TYPES].sort()).toEqual([
    'chess.outbox/multiplayer-availability',
    'chess.outbox/multiplayer-notices',
    'chess.outbox/multiplayer-turn-reminder',
    'chess.outbox/opponent-requested',
  ]);

  await deferred.prepare([OpponentRequested.type]);
  expect(moduleLoads).toBe(1);
});

test('lazy deferred game outbox consumers load app-sub-servers only when actually invoked', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  let moduleLoads = 0;
  const deferred = createDeferredGameServers(deps, {
    loadModule: async () => {
      moduleLoads += 1;
      return import('@libs/runtime-server-ts/app-sub-servers');
    },
  });
  const registry = new OutboxConsumerRegistry();
  deferred.server.registerOutbox?.(registry);
  deferred.attach(registry, () => undefined);

  const importer = registry.get('chess.import-puzzles');
  expect(importer?.prepareAndBind).toBeDefined();
  expect(moduleLoads).toBe(0);

  const prepared = await importer?.prepareAndBind?.(
    {
      db: {
        connect: unavailable,
        disconnect: unavailable,
        query: async () => [],
        run: unavailable,
        prepare: unavailable,
        transaction: unavailable,
      },
      clock: { now: () => 0 },
      createId: () => 'id-1',
    },
    { uploadId: 'u-1', part: 0 }
  );
  expect(prepared).toBeDefined();
  expect(moduleLoads).toBe(1);
});

test('SHIPPED_MATCH_CONTROLS matches TURN_GAMES offered choices, control routing, and speed pools', () => {
  const catalog = createMatchControlCatalog(SHIPPED_MATCH_CONTROLS);
  const speedOf = matchSpeedOf(TURN_GAMES);
  const matchedGames = TURN_GAMES.games.filter(
    (game) => game.capabilities.matchmaking !== undefined
  );
  expect(SHIPPED_MATCH_CONTROLS.map((entry) => entry.id)).toEqual(
    matchedGames.map((game) => game.rules.id)
  );
  for (const choice of offeredMatchChoices(TURN_GAMES)) {
    const expectedGameId = TURN_GAMES.forControl(choice.id).id;
    expect(catalog.gameIdForControl(choice.id)).toBe(expectedGameId);
    expect(catalog.offeredGameIdForControl(choice.id)).toBe(expectedGameId);
    expect(catalog.speedForControl(choice.id)).toBe(
      speedOf({
        white_id: 'a',
        black_id: 'b',
        red_id: null,
        blue_id: null,
        outcome: 'white',
        time_control: choice.id,
        fen: '',
      })
    );
  }
  expect(catalog.gameIdForControl('unknown-game/5+0')).toBeNull();
  expect(catalog.offeredGameIdForControl('unknown-game/5+0')).toBeNull();
});

const SAMPLE_MATCH_ENV: QueryCtx['env'] = {
  actorId: 'alice',
  deviceId: 'dev-1',
  accountId: 'alice',
  isAnon: false,
  now: () => new Date('2026-12-21T18:00:00.000Z'),
};

const SAMPLE_MATCH_ROWS = [
  {
    id: 'g-1',
    fen: 'c4:...',
    time_control: 'connect-four/5+0',
    outcome: 'white',
    created_at: '2026-12-21T17:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    red_id: null,
    blue_id: null,
  },
];

const SAMPLE_STATS_ROWS = [
  {
    row_kind: 'live',
    online_players: 2,
    standing: '',
    time_control: '',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: '',
  },
  {
    row_kind: 'game',
    online_players: 0,
    standing: '',
    time_control: 'connect-four/5+0',
    joined_at_ms: 0,
    observed_at_ms: 0,
    fen: 'c4:...',
  },
];

function makeQueryCtx(rows: Record<string, unknown>[]): QueryCtx {
  return {
    db: { query: async () => rows },
    env: SAMPLE_MATCH_ENV,
  };
}

function createTrackedDeferredRunners() {
  let moduleLoads = 0;
  const deferred = createDeferredGameServers(
    { rooms, billing: null },
    {
      loadModule: async () => {
        moduleLoads += 1;
        return import('@libs/runtime-server-ts/app-sub-servers');
      },
    }
  );
  deferred.attach(new OutboxConsumerRegistry(), () => undefined);
  const runners = new Map(
    (deferred.server.queryRunners ?? []).map((runner) => [
      runner.contract.name,
      runner,
    ])
  );
  return { runners, moduleLoads: () => moduleLoads };
}

test('cold match query runners serve startup and matchmaking reads without importing app-sub-servers', async () => {
  const { runners, moduleLoads } = createTrackedDeferredRunners();

  expect(
    await runners
      .get('matchRecord')
      ?.run?.(makeQueryCtx(SAMPLE_MATCH_ROWS), { userId: 'alice' })
  ).toEqual({ finished: 1, won: 1, drawn: 0 });
  expect(
    await runners
      .get('matchActivity')
      ?.run?.(makeQueryCtx(SAMPLE_MATCH_ROWS), { userId: 'alice' })
  ).toEqual({
    recent: [
      {
        id: 'g-1',
        gameId: 'connect-four',
        result: 'won',
        startedAt: '2026-12-21T17:00:00.000Z',
      },
    ],
  });
  expect(
    await runners
      .get('matchLeaderboard')
      ?.run?.(makeQueryCtx(SAMPLE_MATCH_ROWS), { userId: 'alice' })
  ).toMatchObject({ overall: { total: 2 } });
  expect(
    await runners
      .get('matchmakingStats')
      ?.run?.(makeQueryCtx(SAMPLE_STATS_ROWS), {
        gameId: 'connect-four',
        timeControl: 'connect-four/5+0',
      })
  ).toEqual({
    onlinePlayers: 2,
    searchingInGame: 0,
    searchingAt: [],
    activeGames: 1,
    typicalWaitSeconds: null,
  });
  expect(moduleLoads()).toBe(0);
});

test('cold match query runners transparently fall back to TURN_GAMES for legacy FEN-only rows', async () => {
  const { runners, moduleLoads } = createTrackedDeferredRunners();
  const legacyRows = [
    {
      id: 'g-legacy',
      fen: TURN_GAMES.byId('chess').initial(),
      time_control: null,
      outcome: 'white',
      created_at: '2026-12-21T17:00:00.000Z',
      white_id: 'alice',
      black_id: 'bob',
      red_id: null,
      blue_id: null,
    },
  ];
  expect(
    await runners
      .get('matchActivity')
      ?.run?.(makeQueryCtx(legacyRows), { userId: 'alice' })
  ).toEqual({
    recent: [
      {
        id: 'g-legacy',
        gameId: 'chess',
        result: 'won',
        startedAt: '2026-12-21T17:00:00.000Z',
      },
    ],
  });
  expect(moduleLoads()).toBe(1);
});
