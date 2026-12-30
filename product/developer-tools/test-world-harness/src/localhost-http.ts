// @io-wall-ok network environment
import type { HubSocketData } from '@platform/pubsub-websocket-server/hub-host';
import type { ClientTransport } from '@platform/room-shared/transport';
import { DOORBELL_PATH } from '@product/app-module-shared/doorbell';
import type { Harness } from './create-harness';
import {
  type HarnessPubSubBridge,
  localhostPubSubBridge,
  PUBSUB_UPGRADE_HEADER,
} from './localhost-pubsub-bridge';
import { localhostRoomBridge } from './localhost-room-bridge';
import { forwardHarnessRoomRequest } from './localhost-room-upgrade';
import { installHarnessApiOrigin } from './mode';

const DEFAULT_PORT = 8787;
const ACTOR_HEADER = 'x-harness-actor';
const BROWSER_INGRESS_ID = 'browser';
const PUBSUB_SOCKET_PATHS = ['/api/pubsub', DOORBELL_PATH];

export type HarnessHttpListener = {
  readonly apiUrl: string;
  stop(): Promise<void>;
};

type HarnessSocketData =
  | { readonly kind: 'room'; readonly transport: ClientTransport }
  | { readonly kind: 'pubsub'; readonly pubsub: HubSocketData };

function partitionedResponse(): Response {
  return new Response('Service unavailable', {
    status: 503,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

function isHarnessNetFault(err: unknown): boolean {
  if (err instanceof Error) {
    if (
      err.name === 'HarnessPartitionedError' ||
      err.name === 'HarnessCrashedError'
    ) {
      return true;
    }
  }
  return (
    err instanceof TypeError &&
    (err.message.startsWith('harness partition:') ||
      err.message.startsWith('harness crash:'))
  );
}

async function forwardPubSubUpgrade(
  req: Request,
  ports: {
    readonly pubsubBridge: HarnessPubSubBridge;
    readonly createId: () => string;
    readonly forward: (request: Request) => Promise<Response>;
    readonly upgrade: (data: HubSocketData) => boolean;
  }
): Promise<Response | undefined> {
  const ticket = ports.createId();
  const headers = new Headers(req.headers);
  headers.set(PUBSUB_UPGRADE_HEADER, ticket);
  const response = await ports.forward(new Request(req, { headers }));
  const data = ports.pubsubBridge.take(ticket);
  if (response.status !== 101 || data === undefined) return response;
  if (ports.upgrade(data)) return undefined;
  return new Response('PubSub upgrade failed', { status: 500 });
}

function harnessSocketHandlers(
  roomBridge: ReturnType<typeof localhostRoomBridge>,
  pubsubBridge: HarnessPubSubBridge
): Bun.WebSocketHandler<HarnessSocketData> {
  return {
    async open(ws) {
      if (ws.data.kind === 'pubsub') {
        await pubsubBridge.open(ws.data.pubsub, ws);
        return;
      }
      const { transport } = ws.data;
      transport.subscribe((frame) => ws.send(JSON.stringify(frame)));
      transport.onHandlers({
        onError: () => ws.close(),
        onClose: () => ws.close(),
      });
      try {
        await transport.connect();
      } catch {
        ws.close();
      }
    },
    async message(ws, message) {
      if (ws.data.kind === 'pubsub') {
        await pubsubBridge.message(ws.data.pubsub, String(message), ws);
        return;
      }
      try {
        ws.data.transport.sendJson(JSON.parse(String(message)));
      } catch {
        ws.close(1003, 'invalid JSON frame');
      }
    },
    close(ws) {
      if (ws.data.kind === 'pubsub') {
        void pubsubBridge.close(ws.data.pubsub);
        return;
      }
      roomBridge.close(ws.data.transport);
    },
  };
}

export async function listenHarnessHttpServer(
  harness: Harness
): Promise<HarnessHttpListener> {
  await harness.spawnServer();
  const port = Number(process.env['HARNESS_HTTP_PORT'] ?? DEFAULT_PORT);
  const bridge = localhostRoomBridge(harness);
  const pubsubBridge = localhostPubSubBridge(harness);
  harness.setRoomNamespace(bridge.namespace);
  harness.setPubSubNamespace(pubsubBridge.namespace);
  const server = Bun.serve<HarnessSocketData>({
    port,
    hostname: '127.0.0.1',
    async fetch(req, listener): Promise<Response | undefined> {
      const actorId = req.headers.get(ACTOR_HEADER);
      const from =
        actorId != null && actorId !== '' ? actorId : BROWSER_INGRESS_ID;
      const forward = harness.loadBalancer.fetchFrom(from);
      const isWsUpgrade =
        req.headers.get('upgrade')?.toLowerCase() === 'websocket';
      try {
        if (
          isWsUpgrade &&
          PUBSUB_SOCKET_PATHS.includes(new URL(req.url).pathname)
        ) {
          return await forwardPubSubUpgrade(req, {
            pubsubBridge,
            createId: harness.server.createId,
            forward,
            upgrade: (pubsub) =>
              listener.upgrade(req, { data: { kind: 'pubsub', pubsub } }),
          });
        }
        return await forwardHarnessRoomRequest(req, {
          bridge,
          createId: harness.server.createId,
          forward,
          upgrade: (transport) =>
            listener.upgrade(req, { data: { kind: 'room', transport } }),
        });
      } catch (err) {
        if (isHarnessNetFault(err)) return partitionedResponse();
        throw err;
      }
    },
    websocket: harnessSocketHandlers(bridge, pubsubBridge),
  });
  const apiUrl = server.url.origin;
  const restoreApiOrigin = installHarnessApiOrigin(apiUrl);
  return {
    apiUrl,
    async stop() {
      restoreApiOrigin();
      pubsubBridge.dispose();
      bridge.dispose();
      harness.setPubSubNamespace(undefined);
      harness.setRoomNamespace(undefined);
      await server.stop(true);
    },
  };
}

export { ACTOR_HEADER };
