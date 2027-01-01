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
    // A partition can lose a response after the server has already admitted it.
    data = args.host.takeUpgrade(ticket);
    args.onTraffic?.({ clientId: client.id, kind: 'upgrade', status });
  }
  return status === 101 ? data : undefined;
}

export function inProcessSocket(
  args: SocketHost,
  client: SocketClient
): OpenSocket {
  const { host, timers, net, appBuilds, onTraffic } = args;
  const { id, reachable } = client;
  const record = (kind: 'toHub' | 'toClient', raw: string) =>
    onTraffic?.({
      clientId: id,
      kind,
      op: frameOp(kind, raw),
      bytes: Buffer.byteLength(raw),
    });
  return (address, handlers) => {
    const handshake = new AbortController();
    let data: HubSocketData | undefined;
    let closed = false;
    function close(code?: number) {
      if (closed) return;
      closed = true;
      stopNetwork();
      stopBuild();
      timers.clearInterval(heartbeat);
      if (data === undefined) handshake.abort();
      else args.run(host.close(data));
      if (code !== undefined) handlers.onClose(code);
    }
    function connected() {
      if (!closed && !reachable()) close(1006);
      return !closed;
    }
    const stopNetwork = net.subscribe(connected);
    const build = appBuilds.of(id);
    const stopBuild = appBuilds.watch(id, async (next) => {
      if (next !== build) close(1006);
    });
    const heartbeat = timers.setInterval(connected, PUBSUB_HEARTBEAT_MS);
    const peer = {
      send(raw: string) {
        if (!connected()) return;
        record('toClient', raw);
        handlers.onMessage(raw);
      },
      close: (code = 1000) => close(code),
    };
    async function connect() {
      // openLink installs the client handlers after this function returns.
      await Promise.resolve();
      if (!connected()) return;
      const ticket = await upgrade(args, client, address, handshake.signal);
      if (!connected() || ticket === undefined) return close(1006);
      data = ticket;
      handlers.onOpen();
      if (!closed) await host.open(ticket, peer);
    }
    function deliver(task: Promise<void>) {
      args.run(
        task.catch((error: unknown) => {
          close(1011);
          throw error;
        })
      );
    }
    deliver(connect());
    return {
      send(raw) {
        if (!connected() || data === undefined) return;
        record('toHub', raw);
        deliver(host.message(data, raw, peer));
      },
      close,
    };
  };
}
