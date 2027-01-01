import { describe, expect, test } from 'bun:test';
import { createInMemorySqlClient } from '@platform/sql-client-shared/impl-in-memory';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { APP as FULL_APP } from '@product/app-shell-shared/app-subs';
import {
  APP as BOOT_APP,
  GAME_SERVER_MUTATIONS_BEFORE_ACCEPT,
  loadBootGamePlugins,
  SURFACED_MUTATION_NAMES,
  uploadCatalogueSource,
} from '@product/app-shell-shared/app-subs-boot';
import { localSchema } from '@product/app-shell-shared/local-schema';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { noteGameSessionSeatsMutation } from '@product/game-session-app-module-shared/game-session-seats';
import { createDeferredGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { performNotificationAction } from '@product/notifications-shared/perform-notification-action';

describe('app-subs-boot parity with app-subs', () => {
  test('declares the exact same subs, tables, domains, queries, sessionQueries, and topicMap', () => {
    expect(BOOT_APP.subNames).toEqual(FULL_APP.subNames);
    expect(BOOT_APP.tableNames).toEqual(FULL_APP.tableNames);
    expect(BOOT_APP.tableNames).toEqual(localSchema.cacheTableNames);
    expect(localSchema.domainSchema.snapshot()).toEqual(
      BOOT_APP.schema.snapshot()
    );
    expect(BOOT_APP.domains).toEqual(FULL_APP.domains);
    expect(BOOT_APP.sessionQueries).toEqual(FULL_APP.sessionQueries);
    expect(Object.keys(BOOT_APP.queries).sort()).toEqual(
      Object.keys(FULL_APP.queries).sort()
    );
    expect(Object.keys(BOOT_APP.topicMap).sort()).toEqual(
      Object.keys(FULL_APP.topicMap).sort()
    );
  });

  test('loads the exact same mutation registry lazily and matches surfaced mutation names', async () => {
    const [bootMutations, fullMutations] = await Promise.all([
      BOOT_APP.mutations(),
      FULL_APP.mutations(),
    ]);
    expect(Object.keys(bootMutations).sort()).toEqual(
      Object.keys(fullMutations).sort()
    );
    const expectedSurfaced = Object.values(fullMutations)
      .filter((m) => m.pendingUx === 'pending' || m.pendingUx === 'local')
      .map((m) => m.name)
      .sort();
    expect([...SURFACED_MUTATION_NAMES].sort()).toEqual(expectedSurfaced);
    expect(bootMutations[uploadCatalogueSource.name]).toBe(
      uploadCatalogueSource
    );
  });

  test('gains every game and puzzle catalog once the deferred games arrive', async () => {
    const loaded = await loadBootGamePlugins();
    const ids = (games: typeof FULL_APP.turnGames.games) =>
      games.map((game) => game.rules.id);
    expect(ids(BOOT_APP.turnGames.games)).toEqual(
      ids(FULL_APP.turnGames.games)
    );
    for (const id of ids(FULL_APP.turnGames.games))
      expect(BOOT_APP.puzzlePacksCatalog.byId(id)).toBe(
        FULL_APP.puzzlePacksCatalog.byId(id)
      );
    expect(await loadBootGamePlugins()).toBe(loaded);
  });

  test('locks the saves that must load game servers before accept', () => {
    expect([...GAME_SERVER_MUTATIONS_BEFORE_ACCEPT].sort()).toEqual(
      [
        findOpponentMutation.name,
        preparedOpponentSearchMutation.name,
        performNotificationAction.name,
      ].sort()
    );
  });
});

test('only prepared search withdrawal can use independent delivery in the full and deferred registries', async () => {
  const [bootMutations, fullMutations] = await Promise.all([
    BOOT_APP.mutations(),
    FULL_APP.mutations(),
  ]);
  for (const registry of [fullMutations, bootMutations]) {
    const withdrawals = Object.values(registry).filter(
      (entry) => entry.execution !== 'server' && entry.withdrawal
    );
    expect(withdrawals).toMatchObject([
      {
        name: 'withdrawPreparedOpponentSearch@v1',
        requiresOnline: true,
        pendingUx: 'pending',
      },
    ]);
  }
});

function coldPrepareEnv(): MutationEnv {
  const nowMs = Date.UTC(2026, 11, 24, 8, 30, 0);
  return {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date(nowMs),
    createId: () => 'id-1',
    turnGames: {
      ...FULL_APP.turnGames,
      games: [],
      forPosition: () => {
        throw new Error('Unknown or ambiguous game rules');
      },
    },
  };
}

test('deferred game-session mutations load turnGames before running prepare on a cold worker', async () => {
  let loads = 0;
  const sub = createDeferredGameSessionSub(async () => {
    loads += 1;
    return FULL_APP.turnGames;
  });
  const mutations = await sub.mutations();
  const expectedPrepared = MULTIPLAYER_MUTATIONS.filter(
    (mutation) => mutation.prepare !== undefined
  ).map((mutation) => mutation.name);
  expect(expectedPrepared.length).toBeGreaterThan(0);

  const tx = createInMemorySqlClient();
  const env = coldPrepareEnv();
  const args = {
    spaceId: 'space-1',
    gameId: 'game-1',
    requestId: 'req-1',
    revision: 0,
    uci: 'e2e4',
    setup: 'fleet',
  };
  for (const name of expectedPrepared) {
    const mutation = mutations.find((entry) => entry.name === name);
    expect(mutation?.prepare).toBeDefined();
    await mutation?.prepare?.({ tx, env }, args);
  }
  expect(loads).toBe(expectedPrepared.length);
});

test('noting seats loads the game rules on the server and never on a device', async () => {
  let loads = 0;
  const sub = createDeferredGameSessionSub(async () => {
    loads += 1;
    return FULL_APP.turnGames;
  });
  const note = (await sub.mutations()).find(
    (mutation) => mutation.name === noteGameSessionSeatsMutation.name
  );
  const args = {
    spaceId: 'space-1',
    gameSessionId: 'session-1',
    people: [],
    underWay: false,
  };
  const tx = createInMemorySqlClient();
  const device = coldPrepareEnv();
  if (note === undefined || note.execution === 'server')
    throw new Error('Noting seats must be available on both device and server');
  await note.run({ tx, env: device }, args);
  expect(loads).toBe(0);
  const unavailable = () => {
    throw new Error('noting seats only reads the space');
  };
  const server: MutationEnv = {
    ...device,
    serverNow: device.now,
    rooms: {
      read: async () => ({}),
      hasAuthority: unavailable,
      setAvailability: unavailable,
      send: unavailable,
      disconnect: unavailable,
      sendAndDisconnect: unavailable,
      eraseIdentity: unavailable,
    },
  };
  await note.run({ tx, env: server }, args);
  expect(loads).toBe(1);
});
