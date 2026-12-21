import { MultiplayerAvailability } from '@libs/game-matchmaking-shared-ts/multiplayer-availability';
import {
  MultiplayerNoticesDue,
  MultiplayerTurnReminderDue,
} from '@libs/game-matchmaking-shared-ts/multiplayer-notices';
import { OpponentRequested } from '@libs/game-matchmaking-shared-ts/opponent-requested';
import {
  matchActivity,
  matchLeaderboard,
  matchmakingStats,
  matchRecord,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import {
  catalogueSource,
  uploadCatalogueSource,
} from '@libs/game-puzzle-catalogue-shared-ts/catalogue-source-contracts';
import {
  puzzleContentTopic,
  puzzlePlatformContentTopic,
} from '@libs/game-puzzle-shared-ts/content-topic-map';
import { puzzleCatalogueTopic } from '@libs/game-puzzle-shared-ts/puzzle-catalogue';
import { registerMatchRoomConsumers } from '@libs/game-session-server-ts/multiplayer-room-server';
import { GAME_SERVER_MUTATIONS_BEFORE_ACCEPT } from '@libs/runtime-shared-ts/app-subs-boot';
import type { ComposedSubServers } from '@libs/sub-shared-ts/compose-server';
import { flattenSubs } from '@libs/sub-shared-ts/flatten';
import {
  defineSubServer,
  type RoomGrantsCtx,
  type SubServer,
} from '@libs/sub-shared-ts/server';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { MutationExecutor } from '@pkgs/sync-engine-results-shared-ts/mutation-executor';
import type { ResultQueryRunner } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import type { MutationAuthorizeCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { AppSubServerDeps } from './app-sub-servers-core';

export const DEFERRED_FOREGROUND_OUTBOX_TYPES: ReadonlySet<string> = new Set([
  MultiplayerNoticesDue.type,
  MultiplayerTurnReminderDue.type,
  MultiplayerAvailability.type,
  OpponentRequested.type,
]);

type Ready = (servers: readonly SubServer[]) => void;

type LoadState = {
  registry: OutboxConsumerRegistry | null;
  onReady: Ready | null;
  pending: Promise<readonly SubServer[]> | null;
  sealed: boolean;
  readonly eagerConsumerIds: Set<string>;
  readonly deps: AppSubServerDeps;
};

function unionSorted(
  groups: readonly (readonly string[])[]
): readonly string[] {
  return [...new Set(groups.flat())].sort();
}

function snapshotRunner(
  contract: ResultQueryRunner['contract'],
  load: (name: string) => Promise<ResultQueryRunner>
): ResultQueryRunner {
  return {
    contract,
    singleStatement: true,
    authorize: async (ctx, params) => {
      const runner = await load(contract.name);
      return runner.authorize === undefined
        ? true
        : runner.authorize(ctx, params);
    },
    run: async (ctx, params) => {
      const runner = await load(contract.name);
      assert.ok(
        runner.run !== undefined,
        `game runner ${contract.name} has no snapshot`
      );
      return runner.run(ctx, params);
    },
  };
}

function composedRunner(
  contract: ResultQueryRunner['contract'],
  load: (name: string) => Promise<ResultQueryRunner>
): ResultQueryRunner {
  return {
    contract,
    authorize: async (ctx, params) => {
      const runner = await load(contract.name);
      return runner.authorize === undefined
        ? true
        : runner.authorize(ctx, params);
    },
    compose: async (ctx, params) => {
      const runner = await load(contract.name);
      assert.ok(
        runner.compose !== undefined,
        `game runner ${contract.name} has no compose`
      );
      return runner.compose(ctx, params);
    },
  };
}

function uploadExecutor(
  load: (name: string) => Promise<MutationExecutor>
): MutationExecutor {
  return {
    contract: uploadCatalogueSource,
    authorize: async (ctx, args) => {
      const executor = await load(uploadCatalogueSource.name);
      await executor.authorize?.(ctx, args);
    },
    execute: async (ctx, args) => {
      const executor = await load(uploadCatalogueSource.name);
      return executor.execute(ctx, args);
    },
  };
}

function deferredResultServer(
  state: LoadState,
  loadRunner: (name: string) => Promise<ResultQueryRunner>,
  loadExecutor: (name: string) => Promise<MutationExecutor>
): SubServer {
  return defineSubServer({
    name: 'deferred-game-results',
    pubsubTopics: async () => [
      puzzleCatalogueTopic(),
      puzzleContentTopic,
      puzzlePlatformContentTopic,
    ],
    queryRunners: [
      snapshotRunner(matchmakingStats, loadRunner),
      snapshotRunner(matchRecord, loadRunner),
      snapshotRunner(matchActivity, loadRunner),
      snapshotRunner(matchLeaderboard, loadRunner),
      composedRunner(catalogueSource, loadRunner),
    ],
    mutationExecutors: [uploadExecutor(loadExecutor)],
    registerOutbox(registry) {
      const before = new Set(registry.all().map((consumer) => consumer.id));
      registerMatchRoomConsumers(registry, state.deps.rooms);
      for (const consumer of registry.all()) {
        if (!before.has(consumer.id)) state.eagerConsumerIds.add(consumer.id);
      }
    },
  });
}

function registerDeferredOutboxConsumers(
  registry: OutboxConsumerRegistry,
  eagerConsumerIds: ReadonlySet<string>,
  servers: readonly SubServer[]
): void {
  const staged = new OutboxConsumerRegistry();
  for (const server of servers) {
    server.register?.();
    server.registerOutbox?.(staged);
  }
  for (const consumer of staged.all()) {
    if (!eagerConsumerIds.has(consumer.id)) registry.register(consumer);
  }
}

function loadGameServers(state: LoadState): Promise<readonly SubServer[]> {
  if (state.pending !== null) return state.pending;
  const attempt = (async () => {
    assert.defined(
      state.registry,
      'game servers: outbox registry is not attached'
    );
    const loaded = await import('./app-sub-servers');
    const servers = flattenSubs(
      loaded.gameAppSubServers(state.deps),
      'prepareGameServers'
    );
    state.sealed = true;
    registerDeferredOutboxConsumers(
      state.registry,
      state.eagerConsumerIds,
      servers
    );
    state.onReady?.(servers);
    return servers;
  })();
  state.pending = attempt.then(
    (servers) => servers,
    (error: unknown) => {
      if (!state.sealed) state.pending = null;
      throw error;
    }
  );
  return state.pending;
}

async function runnerNamed(
  state: LoadState,
  name: string
): Promise<ResultQueryRunner> {
  const runner = (await loadGameServers(state))
    .flatMap((server) => server.queryRunners ?? [])
    .find((item) => item.contract.name === name);
  assert.defined(runner, `game runner missing: ${name}`);
  return runner;
}

async function executorNamed(
  state: LoadState,
  name: string
): Promise<MutationExecutor> {
  const executor = (await loadGameServers(state))
    .flatMap((server) => server.mutationExecutors ?? [])
    .find((item) => item.contract.name === name);
  assert.defined(executor, `game executor missing: ${name}`);
  return executor;
}

async function authorizeGameMutation(
  state: LoadState,
  ctx: MutationAuthorizeCtx
): Promise<void> {
  for (const server of await loadGameServers(state)) {
    await server.authorizeMutation?.(ctx);
  }
}

async function gameRoomGrants(
  state: LoadState,
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  const granted = await Promise.all(
    (await loadGameServers(state)).map((server) =>
      server.roomGrants === undefined ? [] : server.roomGrants(ctx)
    )
  );
  return unionSorted(granted);
}

function wrapWithGameServers(
  core: ComposedSubServers,
  state: LoadState
): ComposedSubServers {
  return {
    ...core,
    authorizeMutation: async (ctx) => {
      const needsGame = GAME_SERVER_MUTATIONS_BEFORE_ACCEPT.has(ctx.name);
      if (needsGame) await loadGameServers(state);
      await core.authorizeMutation(ctx);
      if (needsGame) await authorizeGameMutation(state, ctx);
    },
    roomGrants: async (ctx) => {
      const [granted, games] = await Promise.all([
        core.roomGrants(ctx),
        gameRoomGrants(state, ctx),
      ]);
      return unionSorted([granted, games]);
    },
  };
}

function needsGameOutboxConsumers(
  eventTypes: readonly string[] | undefined
): boolean {
  if (eventTypes === undefined) return true;
  return eventTypes.some((type) => DEFERRED_FOREGROUND_OUTBOX_TYPES.has(type));
}

export function createDeferredGameServers(deps: AppSubServerDeps): {
  readonly server: SubServer;
  readonly prepare: (eventTypes?: readonly string[]) => Promise<void>;
  attach(registry: OutboxConsumerRegistry, onReady: Ready): void;
  wrap(core: ComposedSubServers): ComposedSubServers;
} {
  const state: LoadState = {
    registry: null,
    onReady: null,
    pending: null,
    sealed: false,
    eagerConsumerIds: new Set(),
    deps,
  };
  return {
    server: deferredResultServer(
      state,
      (name) => runnerNamed(state, name),
      (name) => executorNamed(state, name)
    ),
    prepare: (eventTypes) =>
      needsGameOutboxConsumers(eventTypes)
        ? loadGameServers(state).then(() => undefined)
        : Promise.resolve(),
    attach(next, ready) {
      state.registry = next;
      state.onReady = ready;
    },
    wrap: (core) => wrapWithGameServers(core, state),
  };
}
