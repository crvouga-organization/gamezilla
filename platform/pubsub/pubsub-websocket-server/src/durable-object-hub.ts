import { crash } from '@platform/assert-shared/crash';
import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
} from '@platform/pubsub-websocket-shared/wire';
import {
  connIdOf,
  createAttachmentHubStore,
  grantsThatFit,
  noteSocket,
  readSocketNote,
} from './attachment-store';
import { type HubMuxHandler, type HubSocket, PubSubHub } from './hub';
import { tellingCount, wrongHub } from './hub-answers';
import {
  decodeHubListenOnly,
  decodeHubMux,
  HUB_LISTEN_ONLY_HEADER,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from './hub-headers';
import {
  decodeHubGrants,
  HUB_GRANTS_HEADER,
  HUB_PUBLISH_BATCH_PATH,
  HUB_PUBLISH_PATH,
  readHubPublish,
  readHubPublishBatch,
} from './hub-http';
import {
  decodeHubMuxIdentity,
  encodeHubMuxIdentity,
  type HubMuxIdentity,
} from './hub-listen-only';
import { type HubSeat, hubIndexOf } from './hub-seat';
import { HUB_RING_PATH, type HubRingConfig, RingSeat } from './ring-seat';
import type { PositionsSource } from './shared-reading';

type DurableObjectStorage = {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list(options: { readonly prefix: string }): Promise<Map<string, unknown>>;
};

export type HubDurableObjectState = {
  readonly id?: object;
  readonly storage: DurableObjectStorage;
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
};

type UpgradeResponseInit = ResponseInit & { readonly webSocket: WebSocket };

export type HubDurableObjectConfig = {
  readonly createId: () => string;
  readonly logger: Logger;
  readonly positions?: PositionsSource | undefined;
  readonly ring?: HubRingConfig | undefined;
  readonly now?: (() => number) | undefined;
  readonly mux?: HubMuxHandler | undefined;
  readonly maxConcurrentMux?: number | undefined;
  readonly onMuxOpen?:
    | ((connId: string, identity: HubMuxIdentity, request: Request) => void)
    | undefined;
  readonly onMuxClose?: ((connId: string) => void) | undefined;
};

declare const WebSocketPair:
  | (new () => readonly [WebSocket, WebSocket])
  | undefined;
declare const WebSocketRequestResponsePair:
  | (new (
      request: string,
      response: string
    ) => unknown)
  | undefined;

const MOVED_CODE = 1012;

function webSocketPairCtor() {
  return typeof WebSocketPair === 'undefined' ? undefined : WebSocketPair;
}

function autoResponsePairCtor() {
  return typeof WebSocketRequestResponsePair === 'undefined'
    ? undefined
    : WebSocketRequestResponsePair;
}

function socketOf(
  ctx: HubDurableObjectState,
  connId: string
): HubSocket | null {
  const [ws] = ctx.getWebSockets(connId);
  if (ws === undefined) return null;
  return {
    send: (raw) => ws.send(raw),
    close: (code, reason) => ws.close(code, reason),
  };
}

function installAutoResponse(ctx: HubDurableObjectState): void {
  const Pair = autoResponsePairCtor();
  if (Pair === undefined) return;
  ctx.setWebSocketAutoResponse?.(new Pair(KEEPALIVE_PING, KEEPALIVE_PONG));
}

async function publishBatchOver(
  hub: PubSubHub,
  request: Request,
  seat: HubSeat | null
): Promise<Response> {
  const messages = await readHubPublishBatch(request);
  if (messages === null) return new Response(null, { status: 400 });
  await hub.publishBatch(messages);
  return tellingCount(204, seat);
}

async function publishOver(
  hub: PubSubHub,
  request: Request,
  seat: HubSeat | null
): Promise<Response> {
  const publish = await readHubPublish(request);
  if (publish === null) return new Response(null, { status: 400 });
  await hub.publish(publish.topic, publish.data);
  return tellingCount(204, seat);
}

async function letGo(
  ctx: HubDurableObjectState,
  hub: PubSubHub,
  staysHere: (home: Topic) => boolean
): Promise<void> {
  for (const ws of ctx.getWebSockets()) {
    const held = readSocketNote(ws);
    const home = held?.grants?.[0];
    if (held === null || home === undefined || staysHere(home)) continue;
    await hub.close(held.connId);
    ws.close(MOVED_CODE, 'moved');
  }
}

function readUpgradeMuxIdentity(
  request: Request,
  config: HubDurableObjectConfig,
  listenOnly: boolean
) {
  if (config.mux === undefined || listenOnly) return null;
  if (!decodeHubMux(request.headers.get(HUB_MUX_HEADER))) return null;
  return decodeHubMuxIdentity(request.headers.get(HUB_MUX_IDENTITY_HEADER));
}

function upgradeMeta(
  listenOnly: boolean,
  muxIdentity: ReturnType<typeof decodeHubMuxIdentity>
) {
  return {
    ...(listenOnly ? { listenOnly: true } : {}),
    ...(muxIdentity !== null ? { mux: true, identity: muxIdentity } : {}),
  };
}

async function acceptUpgrade(
  ctx: HubDurableObjectState,
  config: HubDurableObjectConfig,
  { hub, seat }: { readonly hub: PubSubHub; readonly seat: HubSeat | null },
  request: Request
): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }
  const wanted = decodeHubGrants(request.headers.get(HUB_GRANTS_HEADER));
  const listenOnly = decodeHubListenOnly(
    request.headers.get(HUB_LISTEN_ONLY_HEADER)
  );
  const muxIdentity = readUpgradeMuxIdentity(request, config, listenOnly);
  const Pair = webSocketPairCtor();
  if (wanted === undefined || Pair === undefined) {
    return new Response(null, { status: 400 });
  }
  const reservedBytes =
    muxIdentity === null ? 0 : encodeHubMuxIdentity(muxIdentity).length + 24;
  const grants = grantsThatFit(wanted, reservedBytes);
  const home = grants?.[0];
  if (
    seat !== null &&
    home !== undefined &&
    hubIndexOf(home, seat.count) !== seat.index
  ) {
    return wrongHub(seat);
  }
  const [client, server] = new Pair();
  const connId = config.createId();
  const meta = upgradeMeta(listenOnly, muxIdentity);
  noteSocket(server, { connId, grants, topics: [], ...meta });
  ctx.acceptWebSocket(server, [connId]);
  if (muxIdentity !== null) config.onMuxOpen?.(connId, muxIdentity, request);
  await hub.open(connId, grants, meta);
  const upgrade: UpgradeResponseInit = { status: 101, webSocket: client };
  return new Response(null, upgrade);
}

function createHub(ctx: HubDurableObjectState, config: HubDurableObjectConfig) {
  const store = createAttachmentHubStore(ctx);
  const hub = new PubSubHub({
    store,
    socket: (connId) => socketOf(ctx, connId),
    logger: config.logger,
    positions: config.positions,
    ...(config.now === undefined ? {} : { now: config.now }),
    ...(config.mux === undefined ? {} : { mux: config.mux }),
    ...(config.maxConcurrentMux === undefined
      ? {}
      : { maxConcurrentMux: config.maxConcurrentMux }),
    ...(config.onMuxClose === undefined
      ? {}
      : { onMuxForget: config.onMuxClose }),
  });
  const ring =
    config.ring === undefined
      ? null
      : new RingSeat({
          ...config.ring,
          storage: ctx.storage,
          logger: config.logger,
          connections: store.connections,
          letGo: (staysHere) => letGo(ctx, hub, staysHere),
        });
  return { hub, ring };
}

export function createHubDurableObjectClass(config: HubDurableObjectConfig) {
  return class PubSubHubHost {
    private readonly hub: PubSubHub;
    private readonly ring: RingSeat | null;

    constructor(private readonly ctx: HubDurableObjectState) {
      crash(
        typeof ctx.getWebSockets === 'function',
        'Hub requires hibernatable socket access'
      );
      const { hub, ring } = createHub(ctx, config);
      this.hub = hub;
      this.ring = ring;
      installAutoResponse(ctx);
    }

    async fetch(request: Request): Promise<Response> {
      const path = new URL(request.url).pathname;
      const { hub, ring } = this;
      if (path === HUB_RING_PATH)
        return (await ring?.answer(request)) ?? tellingCount(404, null);
      const seat = (await ring?.take(request)) ?? null;
      if (path === HUB_PUBLISH_PATH && request.method === 'POST')
        return await publishOver(hub, request, seat);
      if (path === HUB_PUBLISH_BATCH_PATH && request.method === 'POST')
        return await publishBatchOver(hub, request, seat);
      if (seat === null || ring === null)
        return await acceptUpgrade(this.ctx, config, { hub, seat }, request);
      const roomy = await ring.withRoom(seat);
      const place = { hub, seat: ring.rightNow(roomy) };
      return await acceptUpgrade(this.ctx, config, place, request);
    }

    async webSocketMessage(
      ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      const connId = connIdOf(ws);
      if (connId === null || typeof message !== 'string') return;
      await this.hub.message(connId, message);
    }

    async webSocketClose(ws: WebSocket): Promise<void> {
      const connId = connIdOf(ws);
      if (connId !== null) await this.hub.close(connId);
    }

    async webSocketError(ws: WebSocket): Promise<void> {
      await this.webSocketClose(ws);
    }
  };
}
