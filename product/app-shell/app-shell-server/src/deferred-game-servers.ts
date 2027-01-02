import { assert } from '@platform/assert-shared/singleton';
import {
  defineOutboxConsumer,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { OutboxConsumerDef } from '@platform/outbox-shared/types';
import type { MutationExecutor } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultQueryRunner } from '@platform/sync-engine-results-shared/result-runner';
import type { MutationAuthorizeCtx } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import { flattenSubs } from '@product/app-module-shared/flatten';
import {
  defineSubServer,
  type RoomGrantsCtx,
  type SubServer,
} from '@product/app-module-shared/server';

import { MultiplayerDeadline } from '@product/game-matchmaking-shared/multiplayer-deadline';
import {
  MultiplayerNoticesDue,
  MultiplayerTurnReminderDue,
} from '@product/game-matchmaking-shared/multiplayer-notices';
import {
  OpponentRequested,
  OpponentRetryDue,
} from '@product/game-matchmaking-shared/opponent-requested';
import { MULTIPLAYER_TELEMETRY } from '@product/game-matchmaking-shared/telemetry';
import { MultiplayerAvailability } from '@product/game-matchmaking-upkeep-shared/multiplayer-availability';
import { syntheticPublicationExpiryConsumer } from '@product/game-puzzle-shared/content-publication';
import {
  puzzleAuthorsLeftTopic,
  puzzleBuiltInContentTopic,
  puzzleContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import { puzzleCatalogueTopic } from '@product/game-puzzle-shared/puzzle-catalogue';
import { PUZZLE_TELEMETRY } from '@product/game-puzzle-shared/telemetry';
import { keepFinishedSessionsConsumer } from '@product/game-session-server/kept-sessions-consumer';
import {
  createMatchControlCatalog,
  type LazyMatchRulesSource,
} from '@product/game-session-server/match-control-catalog';
import { lazyMatchmakingStatsRunner } from '@product/game-session-server/matchmaking-stats-runner';
import {
  applyMatchSeedGrant,
  issueMatchSeedGrant,
  registerMatchRoomConsumers,
  reseedEmptyMatchRoom,
} from '@product/game-session-server/multiplayer-room-server';
import { lazyProfileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { matchWatchServer } from '@product/game-session-server/watch-match';
import { CatalogueLoadRequested } from '@product/puzzle-import-shared/catalogue-load';
import {
  catalogueSource,
  uploadCatalogueSource,
} from '@product/puzzle-import-shared/catalogue-source-contracts';
import type { AppSubServerDeps } from './app-sub-servers-core';
import { SHIPPED_MATCH_CONTROLS } from './shipped-match-controls';

export const DEFERRED_FOREGROUND_OUTBOX_TYPES: ReadonlySet<string> = new Set([
  MultiplayerNoticesDue.type,
  MultiplayerTurnReminderDue.type,
  MultiplayerAvailability.type,
  OpponentRequested.type,
]);

type Ready = (servers: readonly SubServer[]) => void;

type LoadedGameBundle = {
  readonly servers: readonly SubServer[];
  readonly turnGames: TurnGames;
  readonly consumers: ReadonlyMap<string, OutboxConsumerDef>;
};

type GameServersLoader = () => Promise<{
  readonly gameAppSubServers: (deps: AppSubServerDeps) => readonly SubServer[];
  readonly TURN_GAMES: TurnGames;
}>;

type LoadState = {
  registry: OutboxConsumerRegistry | null;
  onReady: Ready | null;
  pending: Promise<LoadedGameBundle> | null;
  sealed: boolean;
  readonly eagerConsumerIds: Set<string>;
  readonly deps: AppSubServerDeps;
  readonly loadModule: GameServersLoader;
};

const shippedMatchCatalog = createMatchControlCatalog(SHIPPED_MATCH_CONTROLS);

function unionSorted(
  groups: readonly (readonly string[])[]
): readonly string[] {
  return [...new Set(groups.flat())].sort();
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

async function loadGameConsumer(
  state: LoadState,
  id: string
): Promise<OutboxConsumerDef> {
  const bundle = await loadGameBundle(state);
  const consumer = bundle.consumers.get(id);
  assert.defined(consumer, `game outbox consumer missing: ${id}`);
  return consumer;
}

function deferredOutboxConsumer<P>(
  state: LoadState,
  spec: {
    readonly id: string;
    readonly on: OutboxConsumerDef<P>['on'];
    readonly delivery?: OutboxConsumerDef['delivery'];
    readonly erases?: OutboxConsumerDef['erases'];
    readonly prepared?: true;
  }
): OutboxConsumerDef<P> {
  const base = defineOutboxConsumer({
    id: spec.id,
    on: spec.on,
    ...(spec.delivery === undefined ? {} : { delivery: spec.delivery }),
    ...(spec.erases === undefined ? {} : { erases: spec.erases }),
    handler: async (ctx, payload) => {
      const consumer = await loadGameConsumer(state, spec.id);
      return consumer.handler(ctx, payload);
    },
  });
  if (spec.prepared !== true) return base;
  return {
    ...base,
    prepareAndBind: async (ctx, payload) => {
      const consumer = await loadGameConsumer(state, spec.id);
      assert.defined(
        consumer.prepareAndBind,
        `game outbox consumer missing prepareAndBind: ${spec.id}`
      );
      return consumer.prepareAndBind(ctx, payload);
    },
  };
}

function registerLazyGameOutboxConsumers(
  registry: OutboxConsumerRegistry,
  state: LoadState
): void {
  registry.register(syntheticPublicationExpiryConsumer);
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.multiplayer-notices',
      on: MultiplayerNoticesDue,
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.multiplayer-turn-reminder',
      delivery: 'unshared',
      on: MultiplayerTurnReminderDue,
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.multiplayer-availability',
      on: MultiplayerAvailability,
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.form-opponent-match',
      on: OpponentRequested,
      erases: [
        'matchmaking_requests',
        'matchmaking_waiting',
        'matchmaking_matched',
      ],
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.retry-opponent-match',
      delivery: 'background',
      on: OpponentRetryDue,
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.settle-multiplayer-deadline',
      delivery: 'background',
      on: MultiplayerDeadline,
      prepared: true,
    })
  );
  registry.register(
    deferredOutboxConsumer(state, {
      id: 'chess.import-puzzles',
      delivery: 'background',
      on: CatalogueLoadRequested,
      prepared: true,
    })
  );
}

function deferredResultServer(
  state: LoadState,
  matchRules: LazyMatchRulesSource,
  loadRunner: (name: string) => Promise<ResultQueryRunner>,
  loadExecutor: (name: string) => Promise<MutationExecutor>
): SubServer {
  return defineSubServer({
    name: 'deferred-game-results',
    subs: [matchWatchServer(state.deps.rooms)],
    telemetryEvents: [...MULTIPLAYER_TELEMETRY, ...PUZZLE_TELEMETRY],
    pubsubTopics: async () => [
      puzzleCatalogueTopic(),
      puzzleContentTopic,
      puzzleBuiltInContentTopic,
      puzzleAuthorsLeftTopic,
    ],
    queryRunners: [
      lazyMatchmakingStatsRunner(matchRules),
      ...lazyProfileMatchRunners(matchRules),
      composedRunner(catalogueSource, loadRunner),
    ],
    roomAdmitted: reseedEmptyMatchRoom(state.deps.rooms),
    roomSeedGrant: issueMatchSeedGrant,
    applyRoomSeedGrant: applyMatchSeedGrant,
    mutationExecutors: [uploadExecutor(loadExecutor)],
    registerOutbox(registry) {
      const before = new Set(registry.all().map((consumer) => consumer.id));
      registerMatchRoomConsumers(registry, state.deps.rooms);
      registry.register(
        keepFinishedSessionsConsumer(matchRules.loadRules, state.deps.rooms)
      );
      registerLazyGameOutboxConsumers(registry, state);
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
): ReadonlyMap<string, OutboxConsumerDef> {
  const staged = new OutboxConsumerRegistry();
  for (const server of servers) {
    server.register?.();
    server.registerOutbox?.(staged);
  }
  const consumers = new Map<string, OutboxConsumerDef>();
  for (const consumer of staged.all()) {
    consumers.set(consumer.id, consumer);
    if (eagerConsumerIds.has(consumer.id)) registry.replace(consumer);
    else registry.register(consumer);
  }
  return consumers;
}

function loadGameBundle(state: LoadState): Promise<LoadedGameBundle> {
  if (state.pending !== null) return state.pending;
  const attempt = (async () => {
    assert.defined(
      state.registry,
      'game servers: outbox registry is not attached'
    );
    const loaded = await state.loadModule();
    const servers = flattenSubs(
      loaded.gameAppSubServers(state.deps),
      'prepareGameServers'
    );
    state.sealed = true;
    const consumers = registerDeferredOutboxConsumers(
      state.registry,
      state.eagerConsumerIds,
      servers
    );
    state.onReady?.(servers);
    return { servers, turnGames: loaded.TURN_GAMES, consumers };
  })();
  state.pending = attempt.then(
    (bundle) => bundle,
    (error: unknown) => {
      if (!state.sealed) state.pending = null;
      throw error;
    }
  );
  return state.pending;
}

function loadGameServers(state: LoadState): Promise<readonly SubServer[]> {
  assert.defined(
    state.registry,
    'game servers: outbox registry is not attached'
  );
  return loadGameBundle(state).then((bundle) => bundle.servers);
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
      const { GAME_SERVER_MUTATIONS_BEFORE_ACCEPT } = await import(
        '@product/app-shell-shared/app-subs-boot'
      );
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
  if (eventTypes === undefined) return false;
  return eventTypes.some((type) => DEFERRED_FOREGROUND_OUTBOX_TYPES.has(type));
}

export function createDeferredGameServers(
  deps: AppSubServerDeps,
  options?: { readonly loadModule?: GameServersLoader }
): {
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
    loadModule: options?.loadModule ?? (() => import('./app-sub-servers')),
  };
  const matchRules: LazyMatchRulesSource = {
    catalog: shippedMatchCatalog,
    loadRules: () => loadGameBundle(state).then((bundle) => bundle.turnGames),
  };
  return {
    server: deferredResultServer(
      state,
      matchRules,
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
