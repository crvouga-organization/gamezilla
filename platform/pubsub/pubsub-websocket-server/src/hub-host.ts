import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
} from '@platform/pubsub-websocket-shared/wire';
import { grantsThatFit } from './attachment-store';
import { type HubDeps, type HubSocket, PubSubHub } from './hub';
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
import type { HubNamespace } from './hub-publisher';
import { createMemoryHubStore } from './memory-hub-store';
import type { PositionsSource } from './shared-reading';

export type HubSocketData = {
  readonly connId: string;
  readonly grants: readonly Topic[] | null;
  readonly listenOnly?: boolean;
};

type ListenerSocket = {
  send(raw: string): void;
  close(code?: number, reason?: string): void;
};

type HostArgs = Pick<HubDeps, 'now' | 'mux'> & {
  readonly createId: () => string;
  readonly logger: Logger;
  readonly upgradeHeader: string;
  readonly positions?: PositionsSource | undefined;
  readonly publishVia?: (request: Request) => Promise<Response>;
  readonly onMuxOpen?: (
    connId: string,
    identity: HubMuxIdentity,
    request: Request
  ) => void;
  readonly onMuxClose?: (connId: string) => void;
};

type MuxUpgrades = WeakMap<
  HubSocketData,
  {
    readonly identity: HubMuxIdentity;
    readonly request: Request;
  }
>;

function listenerSocketOf(
  sockets: ReadonlyMap<string, ListenerSocket>,
  connId: string
): HubSocket | null {
  const ws = sockets.get(connId);
  if (ws === undefined) return null;
  return {
    send: (raw) => ws.send(raw),
    close: (code, reason) => ws.close(code, reason),
  };
}

function isBatchPublish(request: Request): boolean {
  return new URL(request.url).pathname.endsWith(HUB_PUBLISH_BATCH_PATH);
}

function isPublishRequest(request: Request): boolean {
  const path = new URL(request.url).pathname;
  return (
    request.method === 'POST' &&
    (path === HUB_PUBLISH_PATH || path === HUB_PUBLISH_BATCH_PATH)
  );
}

async function publishTo(hub: PubSubHub, request: Request): Promise<Response> {
  if (isBatchPublish(request)) {
    const messages = await readHubPublishBatch(request);
    if (messages === null) return new Response(null, { status: 400 });
    await hub.publishBatch(messages);
    return new Response(null, { status: 204 });
  }
  const body = await readHubPublish(request);
  if (body === null) return new Response(null, { status: 400 });
  await hub.publish(body.topic, body.data);
  return new Response(null, { status: 204 });
}

function muxIdentityOf(
  args: HostArgs,
  request: Request,
  listenOnly: boolean
): HubMuxIdentity | null {
  if (args.mux === undefined || listenOnly) return null;
  return decodeHubMux(request.headers.get(HUB_MUX_HEADER))
    ? decodeHubMuxIdentity(request.headers.get(HUB_MUX_IDENTITY_HEADER))
    : null;
}

function admitTicket(
  args: HostArgs,
  pending: Map<string, HubSocketData>,
  upgrades: MuxUpgrades,
  request: Request
): Response {
  const grants = decodeHubGrants(request.headers.get(HUB_GRANTS_HEADER));
  const listenOnly = decodeHubListenOnly(
    request.headers.get(HUB_LISTEN_ONLY_HEADER)
  );
  const ticket = request.headers.get(args.upgradeHeader) ?? '';
  if (request.signal.aborted || grants === undefined || ticket.length === 0) {
    return new Response(null, { status: 400 });
  }
  const identity = muxIdentityOf(args, request, listenOnly);
  const data: HubSocketData = {
    connId: args.createId(),
    grants:
      identity === null
        ? grants
        : grantsThatFit(grants, encodeHubMuxIdentity(identity).length + 24),
    ...(listenOnly ? { listenOnly: true } : {}),
  };
  pending.set(ticket, data);
  if (identity !== null) upgrades.set(data, { identity, request });
  return new Response(null, { status: 101 });
}

function hubNamespace(
  admit: (request: Request) => Response,
  publish: (request: Request) => Promise<Response>
): HubNamespace {
  return {
    idFromName: (name) => ({ name }),
    get: () => ({
      fetch: async (request) => {
        if (!isPublishRequest(request)) return admit(request);
        return await publish(request);
      },
    }),
  };
}

async function answerSocket(
  hub: PubSubHub,
  data: HubSocketData,
  raw: string,
  ws: ListenerSocket
): Promise<void> {
  if (raw === KEEPALIVE_PING) ws.send(KEEPALIVE_PONG);
  else await hub.message(data.connId, raw);
}

export function createHubHost(args: HostArgs) {
  const sockets = new Map<string, ListenerSocket>();
  const pending = new Map<string, HubSocketData>();
  const upgrades: MuxUpgrades = new WeakMap();
  const hub = new PubSubHub({
    store: createMemoryHubStore(),
    socket: (connId) => listenerSocketOf(sockets, connId),
    logger: args.logger,
    positions: args.positions,
    now: args.now,
    mux: args.mux,
    onMuxForget: args.onMuxClose,
  });
  const publish = (request: Request) => publishTo(hub, request);
  const namespace = hubNamespace(
    (request) => admitTicket(args, pending, upgrades, request),
    args.publishVia ?? publish
  );

  return {
    namespace,
    publish,
    async publishDirect(topic: Topic, data: unknown): Promise<void> {
      await hub.publish(topic, JSON.stringify(data));
    },
    takeUpgrade(ticket: string): HubSocketData | undefined {
      const data = pending.get(ticket);
      pending.delete(ticket);
      return data;
    },
    service(): HubSocketData {
      return { connId: args.createId(), grants: null };
    },
    async open(data: HubSocketData, ws: ListenerSocket): Promise<void> {
      const upgrade = upgrades.get(data);
      upgrades.delete(data);
      if (upgrade !== undefined)
        args.onMuxOpen?.(data.connId, upgrade.identity, upgrade.request);
      sockets.set(data.connId, ws);
      await hub.open(data.connId, data.grants, {
        listenOnly: data.listenOnly === true,
        ...(upgrade === undefined
          ? {}
          : { mux: true, identity: upgrade.identity }),
      });
    },
    message: (data: HubSocketData, raw: string, ws: ListenerSocket) =>
      answerSocket(hub, data, raw, ws),
    async close(data: HubSocketData): Promise<void> {
      sockets.delete(data.connId);
      await hub.close(data.connId);
    },
  };
}
