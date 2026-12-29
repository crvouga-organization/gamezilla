#!/usr/bin/env bun

// @io-wall-ok random network process environment

import workerHandler from '@apps/api/server';
import { ensureWorkerTelemetry } from '@apps/api/worker-telemetry';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { runHttpInvocation } from '@platform/http-client-shared/run-http-invocation';
import { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';
import { createLogger } from '@platform/logger-shared/logger';
import {
  ATTR,
  type Attributes,
} from '@platform/observability-shared/attributes';
import { withSpan } from '@platform/observability-shared/span';
import type { BunRoomSocketData } from '@platform/room-adapter-bun-server/bun-room-host';
import { createBunRoomHost } from '@platform/room-adapter-bun-server/bun-room-host';
import {
  decodeRoomGrants,
  ROOM_GRANTS_HEADER,
} from '@platform/room-server/grants-header';
import { prepareTurnGames } from '@platform/turn-game-shared/game-rules';
import type { ApiWorkerEnv, RoomNamespace } from '@product/app-root-shared/env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  localRoomPeers,
  roomAuthority,
} from '@product/infra-shared/room-authority';
import { roomServiceClient } from '@product/room-app-shared/create-room-service';
import { LOCAL_ROOM_DRAWS_PATH } from '@product/room-app-shared/local-room-draws';
import { localRoomServiceRequest } from '@product/room-app-shared/local-room-service';
import { composeRoomModules } from '@product/spaces-shared/load-game-plugins';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import { chosenRoomDraws } from './chosen-room-draws';
import {
  createLocalPubSubHub,
  LOCAL_PUBSUB_PUBLISH_BATCH_PATH,
  LOCAL_PUBSUB_PUBLISH_PATH,
  LOCAL_PUBSUB_SERVICE_PATH,
  type PubSubSocketData,
} from './local-pubsub-hub';

const PORT = Number(process.env['API_NODE_PORT'] ?? 0);
const NODE_ID = process.env['API_NODE_ID'] ?? 'api-a';
const UPGRADE_HEADER = 'x-bun-room-upgrade';
const log = createLogger({ name: 'api-node', now: wallClock.now });
const draws = chosenRoomDraws(Math.random);

type SocketData =
  | { readonly kind: 'room'; readonly room: BunRoomSocketData }
  | { readonly kind: 'pubsub'; readonly pubsub: PubSubSocketData };

function socketAttributes(data: BunRoomSocketData): Attributes {
  return {
    [ATTR.USER_ID]: data.actor.id,
    [ATTR.APP_ROOM_TOPIC]: data.topic,
    [ATTR.APP_ROOM_MODULE]: data.moduleName,
    [ATTR.APP_ROOM_CONNECTION_ID]: data.connId,
  };
}

async function observeRoomCall<T>(
  name: string,
  attributes: Attributes,
  work: () => Promise<T>
): Promise<T> {
  const topic = String(attributes[ATTR.APP_ROOM_TOPIC] ?? '');
  const run = (): Promise<T> => draws.during(topic, work);
  return runHttpInvocation(localHttp, async (waitUntil) => {
    const telemetry = ensureWorkerTelemetry(
      workerEnv(),
      () => crypto.randomUUID(),
      localHttp
    );
    try {
      return await withSpan(name, run, attributes);
    } finally {
      telemetry.flushWith(waitUntil);
    }
  });
}

await prepareTurnGames(TURN_GAMES);

const rooms = createBunRoomHost({
  readRemoteRoom: (topic) => localHttp.run(() => roomService.read(topic)),
  modules: composeRoomModules(
    GAME_DEFINITIONS,
    () => wallClock.now(),
    draws.random
  ),
  authorize: createSpaceRoomAuthorizer(GAME_DEFINITIONS),
  clock: wallClock,
  timers: wallTimers,
  createId: () => crypto.randomUUID(),
  enqueueWake: (topic, work) => {
    void observeRoomCall(
      'room.schedule',
      { [ATTR.APP_ROOM_TOPIC]: topic },
      work
    ).catch((error: unknown) => {
      log.error('room schedule failed', {
        error,
        [ATTR.APP_ROOM_TOPIC]: topic,
      });
    });
  },
});

const pendingUpgrades = new Map<string, BunRoomSocketData>();

const roomTopics = new WeakMap<object, string>();

function answerRoomUpgrade(topic: string, request: Request): Response {
  const url = new URL(request.url);
  const ticket = request.headers.get(UPGRADE_HEADER) ?? '';
  const admitted = rooms.admit({
    topic,
    moduleName: url.searchParams.get('module') ?? '',
    actorId: request.headers.get('x-actor-id') ?? '',
    clientId: request.headers.get('x-actor-client-id') ?? crypto.randomUUID(),
    grants: decodeRoomGrants(request.headers.get(ROOM_GRANTS_HEADER)),
  });
  if (!admitted.ok) {
    return new Response(JSON.stringify({ error: admitted.error }), {
      status: admitted.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (ticket.length === 0) {
    return new Response(
      JSON.stringify({ error: 'expected WebSocket upgrade' }),
      {
        status: 426,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
  pendingUpgrades.set(ticket, admitted.data);
  return new Response(null, { status: 101 });
}

const roomNamespace: RoomNamespace = {
  idFromName: (name) => {
    const id = { name };
    roomTopics.set(id, name);
    return id;
  },
  get: (id) => ({
    fetch: (request) => {
      const topic = roomTopics.get(id) ?? '';
      if (new URL(request.url).pathname === '/room-service') {
        return fetch(
          localRoomServiceRequest(
            request,
            process.env['API_URL'],
            process.env['LOCAL_ROOM_SERVICE_TOKEN'] ?? ''
          )
        );
      }
      return Promise.resolve(answerRoomUpgrade(topic, request));
    },
  }),
};

const roomPeers = localRoomPeers(process.env['LOCAL_ROOM_PEER_PORTS']);
const roomService = roomServiceClient((topic, request) =>
  fetch(
    localRoomServiceRequest(
      request,
      roomAuthority(roomPeers, topic),
      process.env['LOCAL_ROOM_SERVICE_TOKEN'] ?? ''
    )
  )
);

const pubsubHub = createLocalPubSubHub({
  apiOrigin: process.env['API_URL'],
  serviceToken: process.env['LOCAL_ROOM_SERVICE_TOKEN'] ?? '',
  createId: () => crypto.randomUUID(),
  logger: createLogger({ name: 'pubsub-hub', now: wallClock.now }),
  upgradeHeader: UPGRADE_HEADER,
});

function workerEnv(): ApiWorkerEnv {
  return {
    ...process.env,
    ROOM: roomNamespace,
    PUBSUB_HUB: pubsubHub.namespace,
  };
}

const wallFetch = globalThis.fetch;
const localHttp = createScopedHttpClient({ fetch: wallFetch });
globalThis.fetch = Object.assign(localHttp.fetch, {
  preconnect: wallFetch.preconnect,
});

async function runWorkerRequest(request: Request): Promise<Response> {
  return runHttpInvocation(localHttp, (waitUntil) => {
    const executionContext: ExecutionContext = {
      waitUntil,
      passThroughOnException: () => undefined,
    };
    return workerHandler.fetch(request, workerEnv(), executionContext);
  });
}

function isUpgrade(request: Request): boolean {
  return (request.headers.get('upgrade') ?? '').toLowerCase() === 'websocket';
}

async function routeUpgrade(
  request: Request
): Promise<{ readonly routed: Response; readonly data?: SocketData }> {
  const ticket = crypto.randomUUID();
  const headers = new Headers(request.headers);
  headers.set(UPGRADE_HEADER, ticket);
  const routed = await runWorkerRequest(new Request(request, { headers }));
  const room = pendingUpgrades.get(ticket);
  pendingUpgrades.delete(ticket);
  const pubsub = pubsubHub.takeUpgrade(ticket);
  if (routed.status !== 101) return { routed };
  if (room !== undefined) return { routed, data: { kind: 'room', room } };
  if (pubsub !== undefined) return { routed, data: { kind: 'pubsub', pubsub } };
  return { routed };
}

function roomServiceAuthorized(request: Request): boolean {
  const token = process.env['LOCAL_ROOM_SERVICE_TOKEN'];
  return (
    Boolean(token) && request.headers.get('x-room-service-token') === token
  );
}

async function roomServiceResponse(
  request: Request,
  url: URL
): Promise<Response> {
  if (!roomServiceAuthorized(request)) {
    return new Response(null, { status: 403 });
  }
  const topic = url.searchParams.get('topic') ?? '';
  const moduleName = url.searchParams.get('module') ?? '';
  return observeRoomCall(
    'room.service',
    {
      [ATTR.APP_ROOM_TOPIC]: topic,
      [ATTR.APP_ROOM_MODULE]: moduleName,
    },
    () => rooms.service(topic, moduleName, request)
  );
}

async function chooseRoomDraws(request: Request, url: URL): Promise<Response> {
  if (!roomServiceAuthorized(request))
    return new Response(null, { status: 403 });
  const topic = url.searchParams.get('topic') ?? '';
  const taken = draws.choose(topic, await request.json());
  return new Response(null, { status: taken ? 204 : 400 });
}

function upgradeToSocket(
  request: Request,
  data: SocketData
): Response | undefined {
  if (server.upgrade(request, { data })) return undefined;
  return new Response('websocket upgrade failed', { status: 500 });
}

function pubsubServiceUpgrade(request: Request): Response | undefined {
  const pubsub = pubsubHub.admitService(request);
  if (pubsub === null) return new Response(null, { status: 403 });
  return upgradeToSocket(request, { kind: 'pubsub', pubsub });
}

async function socketUpgrade(request: Request): Promise<Response | undefined> {
  const { routed, data } = await routeUpgrade(request);
  if (data === undefined) return routed;
  return upgradeToSocket(request, data);
}

function isSocketPath(pathname: string): boolean {
  return pathname === '/api/room' || pathname === '/api/pubsub';
}

const server = Bun.serve<SocketData>({
  port: PORT,
  hostname: '127.0.0.1',
  idleTimeout: 60,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/__room-service') {
      return roomServiceResponse(request, url);
    }
    if (url.pathname === LOCAL_ROOM_DRAWS_PATH) {
      return chooseRoomDraws(request, url);
    }
    if (
      url.pathname === LOCAL_PUBSUB_PUBLISH_PATH ||
      url.pathname === LOCAL_PUBSUB_PUBLISH_BATCH_PATH
    ) {
      return await pubsubHub.publish(request);
    }
    if (url.pathname === LOCAL_PUBSUB_SERVICE_PATH && isUpgrade(request)) {
      return pubsubServiceUpgrade(request);
    }
    if (!isSocketPath(url.pathname) || !isUpgrade(request)) {
      return await runWorkerRequest(request);
    }
    return await socketUpgrade(request);
  },
  websocket: {
    async open(ws) {
      const data = ws.data;
      if (data.kind === 'pubsub') {
        await pubsubHub.open(data.pubsub, ws);
        return;
      }
      try {
        await observeRoomCall(
          'room.websocket.open',
          socketAttributes(data.room),
          () =>
            rooms.open(
              data.room,
              (raw) => {
                ws.send(raw);
              },
              (code, reason) => ws.close(code, reason)
            )
        );
      } catch {
        ws.close(1011, 'Room unavailable');
      }
    },
    async message(ws, message) {
      const data = ws.data;
      if (data.kind === 'pubsub') {
        await pubsubHub.message(data.pubsub, String(message), ws);
        return;
      }
      try {
        await observeRoomCall(
          'room.websocket.message',
          socketAttributes(data.room),
          () => rooms.message(data.room, String(message))
        );
      } catch {
        ws.close(1011, 'Room unavailable');
      }
    },
    close(ws) {
      const data = ws.data;
      if (data.kind === 'pubsub') {
        void pubsubHub.close(data.pubsub);
        return;
      }
      try {
        rooms.close(data.room);
      } catch (error) {
        log.error('room close failed', {
          error,
          ...socketAttributes(data.room),
        });
      }
    },
  },
});

const DEFAULT_CRON_INTERVAL_MS = 15_000;

function startLocalScheduledCron(): () => void {
  const configured = process.env['API_CRON_INTERVAL_MS'];
  const intervalMs =
    configured === undefined ? DEFAULT_CRON_INTERVAL_MS : Number(configured);
  if (NODE_ID !== 'api-a' || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    return () => undefined;
  }
  let inFlight = false;
  let stopped = false;
  const runTick = (): void => {
    if (stopped || inFlight) return;
    inFlight = true;
    void runHttpInvocation(localHttp, (waitUntil) =>
      workerHandler.scheduled(
        {
          cron: '*/1 * * * *',
          scheduledTime: wallClock.now(),
          noRetry: false,
        },
        workerEnv(),
        {
          waitUntil,
          passThroughOnException: () => undefined,
        }
      )
    )
      .catch((error: unknown) => {
        if (!stopped) log.error('local scheduled cron failed', { error });
      })
      .finally(() => {
        inFlight = false;
      });
  };
  const timerId = wallTimers.setInterval(runTick, intervalMs);
  return () => {
    stopped = true;
    wallTimers.clearInterval(timerId);
  };
}

const stopCron = startLocalScheduledCron();

process.stdout.write(
  `${JSON.stringify({ node: NODE_ID, origin: server.url.origin })}\n`
);

const stop = (): void => {
  stopCron();
  rooms.dispose();
  void server.stop(true).then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
