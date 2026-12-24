// @io-wall-ok clock timers network
import { workerWallPorts } from '@apps/synthetic-population-worker/wall-io';
import { createWorkerRpc } from '@apps/synthetic-population-worker/worker-rpc';
import {
  MatchMoveApplied,
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { createHarness } from '@product/test-world-harness/create-harness';
import { localhostRoomBridge } from '@product/test-world-harness/localhost-room-bridge';
import {
  forwardHarnessRoomRequest,
  type HarnessRoomSocket,
  harnessRoomSocketHandlers,
} from '@product/test-world-harness/localhost-room-upgrade';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { SyntheticPopulationAdministration } from '@product/synthetic-population-server/synthetic-population-administration';
import { SyntheticPopulationRepository } from '@product/synthetic-population-server/synthetic-population-repository';
import { realTimeRuntime } from '@platform/test-runtime-shared/real-time-runtime';
import sql from '@platform/sql-shared/sql';
import { lostMoveAcknowledgement } from './lost-acknowledgement';
import {
  PUBSUB_UPGRADE_HEADER,
  type PubSubSocket,
  runtimePubSub,
} from './runtime-pubsub';

type BackendSocket = HarnessRoomSocket | PubSubSocket;
type Harness = Awaited<ReturnType<typeof createHarness>>;
type Bridge = ReturnType<typeof localhostRoomBridge>;
type Messaging = ReturnType<typeof runtimePubSub>;
type Acknowledgement = ReturnType<typeof lostMoveAcknowledgement>;
type Wall = ReturnType<typeof workerWallPorts>;
type Serve = (
  request: Request,
  upgrade: (data: BackendSocket) => boolean
) => Promise<Response | undefined>;
type RequestLog = { path: string; status: number | null }[];
type Gateway = {
  serve: Serve;
  bridge: Bridge | null;
  readonly acknowledgement: Acknowledgement;
};
type RouterPorts = {
  wall: Wall;
  messaging: Messaging;
  bridge: Bridge;
  forward: (request: Request) => Promise<Response>;
};

function isUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

function isRoomSocket(
  ws: Bun.ServerWebSocket<BackendSocket>
): ws is Bun.ServerWebSocket<HarnessRoomSocket> {
  return !('pubsub' in ws.data);
}

function isPubSubSocket(
  ws: Bun.ServerWebSocket<BackendSocket>
): ws is Bun.ServerWebSocket<PubSubSocket> {
  return 'pubsub' in ws.data;
}

export async function runtimeBackend(desired: number) {
  const cleanup = new AsyncDisposableStack();
  try {
    return await openRuntimeBackend(desired, cleanup);
  } catch (error) {
    await cleanup.disposeAsync();
    throw error;
  }
}

function backendWebSocket(
  messaging: Messaging,
  rooms: Bun.WebSocketHandler<HarnessRoomSocket>,
  acknowledgement: Acknowledgement
): Bun.WebSocketHandler<BackendSocket> {
  return {
    open(ws) {
      if (isRoomSocket(ws)) {
        ws.data.transport = acknowledgement.over(ws.data.transport, () =>
          ws.close()
        );
        return rooms.open?.(ws);
      }
      if (isPubSubSocket(ws)) return messaging.host.open(ws.data.pubsub, ws);
    },
    message(ws, message) {
      if (isRoomSocket(ws)) return rooms.message?.(ws, message);
      if (isPubSubSocket(ws))
        return messaging.host.message(ws.data.pubsub, String(message), ws);
    },
    close(ws, code, reason) {
      if (isRoomSocket(ws)) return rooms.close?.(ws, code, reason);
      if (isPubSubSocket(ws)) return messaging.host.close(ws.data.pubsub);
    },
  };
}

async function pubSubRoute(
  ports: RouterPorts,
  request: Request,
  upgrade: (data: BackendSocket) => boolean
): Promise<Response | undefined> {
  const ticket = ports.wall.createId();
  const headers = new Headers(request.headers);
  headers.set(PUBSUB_UPGRADE_HEADER, ticket);
  const response = await ports.forward(new Request(request, { headers }));
  const pubsub = ports.messaging.host.takeUpgrade(ticket);
  if (response.status !== 101 || pubsub === undefined) return response;
  if (upgrade({ pubsub })) return undefined;
  return new Response('Live-update upgrade failed', { status: 500 });
}

function createRouter(ports: RouterPorts): Serve {
  return async (request, upgrade) => {
    if (new URL(request.url).pathname === '/api/pubsub' && isUpgrade(request))
      return pubSubRoute(ports, request, upgrade);
    return forwardHarnessRoomRequest(request, {
      bridge: ports.bridge,
      createId: ports.wall.createId,
      forward: ports.forward,
      upgrade: (transport) => upgrade({ transport }),
    });
  };
}

function harnessForward(
  harness: Harness,
  requests: RequestLog
): (request: Request) => Promise<Response> {
  return async (request) => {
    const entry: RequestLog[number] = {
      path: new URL(request.url).pathname,
      status: null,
    };
    requests.push(entry);
    const response = await harness.loadBalancer.fetchFrom(
      'synthetic-population-worker'
    )(request);
    entry.status = response.status;
    return response;
  };
}

async function configureAdministration(
  repository: SyntheticPopulationRepository,
  administration: SyntheticPopulationAdministration,
  desired: number,
  wall: Wall
): Promise<void> {
  const config = await repository.config();
  await administration.configure(
    {
      ...config,
      desired,
      capacityPerWorker: Math.max(1, desired),
      actionIntervalMs: 500,
    },
    wall.createId()
  );
}

async function matchedGameIds(harness: Harness): Promise<string[]> {
  const games = await harness.serverSql.sqlClient.query(
    sql<{
      id: string;
    }>`SELECT id FROM chess_multiplayer_games WHERE deleted_at IS NULL`
  );
  return games.map((game) => game.id);
}

function roomMoves(harness: Harness, gameId: string) {
  const journal = harness.roomNode.exportTopic(matchRoomTopic(gameId));
  return (journal?.entries ?? []).flatMap(({ event, actor }) =>
    MatchMoveApplied.is(event)
      ? [
          {
            owner_id: actor?.id ?? null,
            game_id: gameId,
            revision: event.payload.revision,
          },
        ]
      : []
  );
}

function backendQueries(harness: Harness) {
  return {
    async liveGames() {
      const games = await matchedGameIds(harness);
      return Promise.all(
        games.map(async (id) =>
          matchRoomGame(
            await harness.roomNode.services.read(matchRoomTopic(id))
          )
        )
      );
    },
    async matchmakingDiagnostics() {
      const db = harness.serverSql.sqlClient;
      return {
        deliveries: await db.query(
          sql<
            Record<string, unknown>
          >`SELECT consumer_id, attempts, last_error FROM outbox_deliveries WHERE last_error IS NOT NULL`
        ),
        searches: await db.query(
          sql<
            Record<string, unknown>
          >`SELECT standing, time_control FROM chess_opponent_searches WHERE deleted_at IS NULL`
        ),
        games: await db.query(
          sql<
            Record<string, unknown>
          >`SELECT id, outcome, setup_ready FROM chess_multiplayer_games WHERE deleted_at IS NULL`
        ),
      };
    },
    async acceptedGameMoves() {
      const uploaded = await harness.serverSql.sqlClient.query(sql<{
        owner_id: string;
        game_id: string;
      }>`
        SELECT owner_id, game_id FROM chess_multiplayer_commands
        WHERE kind = ${'move'} AND deleted_at IS NULL`);
      const games = await matchedGameIds(harness);
      return [...uploaded, ...games.flatMap((id) => roomMoves(harness, id))];
    },
    moveEffects(move: { readonly gameId: string; readonly revision: number }) {
      return roomMoves(harness, move.gameId).filter(
        (applied) => applied.revision === move.revision + 1
      );
    },
    async replaceStoredCheckpoint(userId: string, value: unknown) {
      await harness.serverSql.sqlClient.run(
        sql`UPDATE population_users SET checkpoint = ${JSON.stringify(value)} WHERE id = ${userId}`
      );
    },
  };
}

function startBackendServer(
  messaging: Messaging,
  gateway: Gateway,
  cleanup: AsyncDisposableStack
) {
  const rooms = harnessRoomSocketHandlers({
    close: (transport) => gateway.bridge?.close(transport),
  });
  const server = Bun.serve<BackendSocket>({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request, listener) =>
      gateway.serve(request, (data) => listener.upgrade(request, { data })),
    websocket: backendWebSocket(messaging, rooms, gateway.acknowledgement),
  });
  cleanup.defer(() => {
    gateway.bridge?.dispose();
    return server.stop();
  });
  return server;
}

function backendStores(
  harness: Harness,
  ports: ConstructorParameters<typeof SyntheticPopulationRepository>[1]
) {
  return {
    repository: new SyntheticPopulationRepository(
      harness.serverSql.sqlClient,
      ports
    ),
    administration: new SyntheticPopulationAdministration(
      harness.serverSql.sqlClient,
      ports
    ),
  };
}

async function openBackendSession(
  cleanup: AsyncDisposableStack,
  offset: { ms: number }
) {
  const session = await realTimeRuntime({ network: 'model' })
    .with((source) => ({
      clock: { now: () => source.ports.clock.now() + offset.ms },
    }))
    .open(7221);
  cleanup.defer(() => session.dispose());
  return session;
}

async function openRuntimeBackend(
  desired: number,
  cleanup: AsyncDisposableStack
) {
  const offset = { ms: 0 };
  const session = await openBackendSession(cleanup, offset);
  const wall = workerWallPorts();
  const token = `${wall.createId()}-${wall.createId()}`;
  const gateway: Gateway = {
    serve: async () => new Response('The backend is starting', { status: 503 }),
    bridge: null,
    acknowledgement: lostMoveAcknowledgement(),
  };
  const services = new AsyncDisposableStack();
  cleanup.defer(() => services.disposeAsync());
  const messaging = runtimePubSub(wall);
  services.defer(() => messaging.close());
  const server = startBackendServer(messaging, gateway, cleanup);
  const harness = await createHarness(session, {
    composition: APP_COMPOSITION,
    serverEvents: messaging.events,
    secretValues: {
      POPULATION_WORKER_TOKEN: token,
      WEB_CLIENT_ORIGIN: server.url.origin,
    },
  });
  services.defer(() => harness.dispose());
  await harness.spawnServer();
  const roomBridge = localhostRoomBridge(harness);
  gateway.bridge = roomBridge;
  harness.setRoomNamespace(roomBridge.namespace);
  harness.setPubSubNamespace(messaging.host.namespace);
  const { repository, administration } = backendStores(harness, {
    ...session.ports,
    notify: async () => undefined,
  });
  await configureAdministration(repository, administration, desired, wall);
  const requests: RequestLog = [];
  gateway.serve = createRouter({
    wall,
    messaging,
    bridge: roomBridge,
    forward: harnessForward(harness, requests),
  });
  return {
    origin: server.url.origin,
    rpc: createWorkerRpc(server.url.origin, token, wall.http),
    workerToken: token,
    wall,
    repository,
    administration,
    requests,
    acknowledgement: gateway.acknowledgement,
    ...backendQueries(harness),
    advanceServerTime(ms: number) {
      offset.ms += ms;
    },
    close: () => cleanup.disposeAsync(),
  };
}
