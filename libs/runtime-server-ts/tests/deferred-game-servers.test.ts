import { expect, test } from 'bun:test';
import { MultiplayerGameChanged } from '@libs/game-matchmaking-shared-ts/match-room';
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
import { APP } from '@libs/runtime-shared-ts/app-subs';
import {
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';
import { flattenSubs } from '@libs/sub-shared-ts/flatten';
import type { SubServer } from '@libs/sub-shared-ts/server';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';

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

test('deferred foreground outbox types cover every omitted non-background game consumer and match rooms are registered eagerly', async () => {
  const deps: AppSubServerDeps = { rooms, billing: null };
  const full = composeSubServers(appSubServers(deps));
  const parts = appSubServerCore(deps);
  const deferred = createDeferredGameServers(deps);
  const cold = composeSubServers([
    ...parts.beforeGames,
    deferred.server,
    ...parts.afterGames,
  ]);
  deferred.attach(cold.outboxConsumers, () => undefined);

  const coldIds = new Set(cold.outboxConsumers.all().map((c) => c.id));
  expect(coldIds.has('chess.match-room-state')).toBe(true);
  expect(coldIds.has('chess.match-room-membership')).toBe(true);

  const omittedForegroundTypes = [
    ...new Set(
      full.outboxConsumers
        .all()
        .filter(
          (consumer) =>
            !coldIds.has(consumer.id) &&
            consumer.delivery !== 'background' &&
            !consumer.id.startsWith('telemetry:')
        )
        .map((consumer) => consumer.on.type)
    ),
  ].sort();
  expect([...DEFERRED_FOREGROUND_OUTBOX_TYPES].sort()).toEqual(
    omittedForegroundTypes
  );

  await deferred.prepare([
    spaceRoomJoined.type,
    spaceRoomMembershipChanged.type,
    MultiplayerGameChanged.type,
  ]);
  expect(
    cold.outboxConsumers
      .all()
      .map((c) => c.id)
      .sort()
  ).toEqual([...coldIds].sort());

  await deferred.prepare();
  expect(
    cold.outboxConsumers
      .all()
      .map((c) => c.id)
      .sort()
  ).toEqual(
    full.outboxConsumers
      .all()
      .map((c) => c.id)
      .sort()
  );
});
