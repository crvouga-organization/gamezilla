import type { Timers } from '@platform/clock-shared/types';
import type {
  createHubHost,
  HubSocketData,
} from '@platform/pubsub-websocket-server/hub-host';
import type { OpenSocket } from '@platform/pubsub-websocket-shared/socket';
import {
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
  parseClientFrame,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';
import type { ServerHttp } from '@product/app-module-shared/sync';
import { applySocketBuild, type HarnessAppBuilds } from './app-build';
import { PUBSUB_UPGRADE_HEADER } from './localhost-pubsub-bridge';
import type { HarnessNet } from './net';
import { PUBSUB_HEARTBEAT_MS } from './partition-aware-pubsub';

export type PubSubTraffic =
  | {
      readonly clientId: string;
      readonly kind: 'upgrade';
      readonly status: number | null;
    }
  | {
      readonly clientId: string;
      readonly kind: 'toHub' | 'toClient';
      readonly op: string;
      readonly bytes: number;
    };

export type InProcessPubSubOptions = {
  readonly onTraffic?: (event: PubSubTraffic) => void;
};

export type SocketClient = {
  readonly id: string;
  readonly fetch: ServerHttp;
  readonly reachable: () => boolean;
};

type SocketHost = InProcessPubSubOptions & {
  readonly host: ReturnType<typeof createHubHost>;
  readonly net: HarnessNet;
  readonly appBuilds: HarnessAppBuilds;
  readonly timers: Timers;
  readonly nextTicket: () => string;
  readonly run: (task: Promise<void>) => void;
};

function frameOp(direction: 'toHub' | 'toClient', raw: string): string {
  if (raw === KEEPALIVE_PING || raw === KEEPALIVE_PONG) return raw;
  const frame =
    direction === 'toHub' ? parseClientFrame(raw) : parseHubFrame(raw);
  return frame?.op ?? 'unknown';
}

async function upgrade(
  args: SocketHost,
  client: SocketClient,
  address: string,
  signal: AbortSignal
): Promise<HubSocketData | undefined> {
  const url = new URL(address);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  applySocketBuild(url, args.appBuilds.of(client.id));
  const ticket = args.nextTicket();
  let status: number | null = null;
  let data: HubSocketData | undefined;
  try {
    const request = new Request(url, {
      headers: { upgrade: 'websocket', [PUBSUB_UPGRADE_HEADER]: ticket },
      signal,
    });
    const response = await client.fetch(request).catch(() => null);
    status = response?.status ?? null;
  } finally {
    data = args.host.takeUpgrade(ticket);
    args.onTraffic?.({ clientId: client.id, kind: 'upgrade', status });
  }
  return status === 101 ? data : undefined;
}

type Link = {
  readonly args: SocketHost;
  readonly client: SocketClient;
  readonly address: string;
  readonly handlers: Parameters<OpenSocket>[1];
};

function recordFrame(
  { args, client }: Link,
  kind: 'toHub' | 'toClient',
  raw: string
) {
  args.onTraffic?.({
    clientId: client.id,
    kind,
    op: frameOp(kind, raw),
    bytes: Buffer.byteLength(raw),
  });
}

function watchReachability(
  { args, client }: Link,
  check: () => void,
  lost: () => void
) {
  const { net, appBuilds, timers } = args;
  const build = appBuilds.of(client.id);
  const stopNetwork = net.subscribe(check);
  const stopBuild = appBuilds.watch(client.id, (next) => {
    if (next !== build) lost();
    return Promise.resolve();
  });
  const heartbeat = timers.setInterval(check, PUBSUB_HEARTBEAT_MS);
  return () => {
    stopNetwork();
    stopBuild();
    timers.clearInterval(heartbeat);
  };
}

function openInProcessLink(link: Link): ReturnType<OpenSocket> {
  const { args, client, address, handlers } = link;
  const { host } = args;
  const handshake = new AbortController();
  let data: HubSocketData | undefined;
  let closed = false;
  const stopWatching = watchReachability(link, connected, () => close(1006));
  function close(code?: number) {
    if (closed) return;
    closed = true;
    stopWatching();
    if (data === undefined) handshake.abort();
    else args.run(host.close(data));
    if (code !== undefined) handlers.onClose(code);
  }
  function connected() {
    if (!closed && !client.reachable()) close(1006);
    return !closed;
  }
  const peer = {
    send(raw: string) {
      if (!connected()) return;
      recordFrame(link, 'toClient', raw);
      handlers.onMessage(raw);
    },
    close: (code = 1000) => close(code),
  };
  async function connect() {
    await Promise.resolve();
    if (!connected()) return;
    const ticket = await upgrade(args, client, address, handshake.signal);
    if (!connected() || ticket === undefined) {
      close(1006);
      return;
    }
    data = ticket;
    handlers.onOpen();
    if (!closed) await host.open(ticket, peer);
  }
  const deliver = (task: Promise<void>) =>
    args.run(
      task.catch((error: unknown) => {
        close(1011);
        throw error;
      })
    );
  deliver(connect());
  return {
    send(raw) {
      if (!connected() || data === undefined) return;
      recordFrame(link, 'toHub', raw);
      deliver(host.message(data, raw, peer));
    },
    close,
  };
}

export function inProcessSocket(
  args: SocketHost,
  client: SocketClient
): OpenSocket {
  return (address, handlers) =>
    openInProcessLink({ args, client, address, handlers });
}
