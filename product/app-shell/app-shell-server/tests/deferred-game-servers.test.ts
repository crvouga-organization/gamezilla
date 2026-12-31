import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { REQUESTS_KEPT_MS } from '@platform/matchmaking-sql-shared/earlier-searches';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { flattenSubs } from '@product/app-module-shared/flatten';
import type { SubServer } from '@product/app-module-shared/server';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import {
  APP_ACCOUNT_PRIVACY,
  type AppSubServerDeps,
  appSubServerCore,
} from '@product/app-shell-server/app-sub-servers-core';
import {
  createDeferredGameServers,
  DEFERRED_FOREGROUND_OUTBOX_TYPES,
} from '@product/app-shell-server/deferred-game-servers';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { SHIPPED_MATCH_CONTROLS } from '@product/app-shell-server/shipped-match-controls';
import { APP } from '@product/app-shell-shared/app-subs';
import { accountMutationEnv } from '@product/auth-shared/account-mutation-env';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { offeredMatchChoices } from '@product/game-matchmaking-shared/match-choice';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import { OpponentRequested } from '@product/game-matchmaking-shared/opponent-requested';
import { matchSpeedOf } from '@product/game-matchmaking-shared/profile-match-standings';
import { GAME_SESSION_PRIVACY_NAME } from '@product/game-session-app-module-shared/account-privacy';
import { createMatchControlCatalog } from '@product/game-session-server/match-control-catalog';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@product/spaces-shared/space-withdrawal';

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
  expect(APP_ACCOUNT_PRIVACY.map(({ name }) => name)).toEqual(
    APP.accountPrivacy.map(({ name }) => name)
  );
  const shared = new Set(APP.accountPrivacy);
  expect(
    APP_ACCOUNT_PRIVACY.filter((contribution) => !shared.has(contribution)).map(
      ({ name }) => name
    )
  ).toEqual([GAME_SESSION_PRIVACY_NAME]);
});

test('cold outbox registry and telemetry cover every game consumer lazily without loading app-sub-servers on scheduled rounds', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  const full = composeSubServers(appSubServers(deps));
  const parts = appSubServerCore(deps);
  let moduleLoads = 0;
  const deferred = createDeferredGameServers(deps, {
    loadModule: async () => {
      moduleLoads += 1;
      return import('@product/app-shell-server/app-sub-servers');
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
        erases: [...(consumer.erases ?? [])].sort(),
        retryPolicy: consumer.retryPolicy ?? null,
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

  const stub = cold.outboxConsumers.get('chess.form-opponent-match');
  await deferred.prepare([OpponentRequested.type]);
  expect(moduleLoads).toBe(1);
  expect(cold.outboxConsumers.get('chess.form-opponent-match')).not.toBe(stub);
  expect(shape(cold.outboxConsumers)).toEqual(shape(full.outboxConsumers));
});

test('lazy deferred game outbox consumers load app-sub-servers only when actually invoked', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  let moduleLoads = 0;
  const deferred = createDeferredGameServers(deps, {
    loadModule: async () => {
      moduleLoads += 1;
      return import('@product/app-shell-server/app-sub-servers');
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
    db: {
      query: async ({ sql }) =>
        sql.includes('game_finished_sessions') ? [] : rows,
    },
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
        return import('@product/app-shell-server/app-sub-servers');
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
  for (const [stakes, total] of [
    ['rated', 2],
    ['casual', 0],
    [undefined, 0],
    [null, 0],
    ['unexpected', 0],
  ] as const) {
    const rows = SAMPLE_MATCH_ROWS.map((row) => ({ ...row, stakes }));
    expect(
      await runners
        .get('matchLeaderboard')
        ?.run?.(makeQueryCtx(rows), { userId: 'alice' })
    ).toMatchObject({ overall: { total } });
  }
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

// regression: deferred-matchmaking-consumer-dropped-erases
test('deferred chess.form-opponent-match keeps erases under the mutation guard', async () => {
  const nowMs = Date.parse('2026-12-30T12:00:00.000Z');
  const oldIso = new Date(nowMs - REQUESTS_KEPT_MS - 1_000).toISOString();
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 3,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 3, startMs: nowMs });
  try {
    await reconcileDeclaredPostgresSchemas({
      sqlClient: db,
      dbScope,
      logger: createNoopLogger(),
      clock: ports.clock,
      skipAdvisoryLock: true,
      skipIndexReconcile: true,
    });
    await db.run(sql`INSERT INTO matchmaking_waiting
      (id, owner_id, accepted_order, joined_at, data, formulas, partition_signature, group_size, metadata, primary_rating, primary_bucket, created_at, updated_at, deleted_at)
      VALUES ('w-old', 'alice', 1, ${nowMs - 10_000}, '{}', '[]', 'sig', 2, NULL, 1500, 15, ${oldIso}, ${oldIso}, ${oldIso})`);
    await db.run(sql`INSERT INTO matchmaking_requests
      (id, owner_id, request_id, kind, result, created_at, updated_at, deleted_at)
      VALUES ('r-old', 'alice', 'req-1', 'join', '{}', ${oldIso}, ${oldIso}, NULL)`);
    const deferred = createDeferredGameServers({ rooms, billing: null });
    const registry = new OutboxConsumerRegistry();
    deferred.server.registerOutbox?.(registry);
    deferred.attach(registry, () => undefined);
    const consumer = registry.get('chess.form-opponent-match');
    expect(consumer).toBeDefined();
    if (consumer === undefined) return;
    await db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, accountMutationEnv('', ports), {
        hardDeletable: new Set(consumer.erases ?? []),
      });
      await consumer.handler(
        { tx: wrapped.tx, clock: ports.clock, createId: ports.createId },
        { ownerId: 'alice' }
      );
    });
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM matchmaking_waiting`)
    ).toEqual([]);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM matchmaking_requests`)
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
