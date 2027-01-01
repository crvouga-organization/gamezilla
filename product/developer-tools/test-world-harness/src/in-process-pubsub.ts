import { present } from '@platform/assert-shared/present';
import type { Timers } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { createHubHost } from '@platform/pubsub-websocket-server/hub-host';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import { readTopicPositions } from '@platform/sync-engine-server/topic-positions';
import {
  type ClientPubSubArgs,
  pubsubSocketUrl,
} from '@product/app-env-client/create-client-pubsub';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import { ingestBrowserTelemetrySample } from '@product/app-root-server/browser-telemetry-ingress';
import {
  createAppMuxHandler,
  extractMuxBearerToken,
} from '@product/app-root-server/mux-dispatch';
import { verifyServerSession } from '@product/app-root-server/mux-session';
import { isMuxEnabledForSubject } from '@product/app-root-shared/feature-flags';
import type { HarnessKernel } from './create-harness';
import {
  type InProcessPubSubOptions,
  inProcessSocket,
  type SocketClient,
} from './in-process-pubsub-socket';
import { PUBSUB_UPGRADE_HEADER } from './localhost-pubsub-bridge';

export type {
  InProcessPubSubOptions,
  PubSubTraffic,
} from './in-process-pubsub-socket';

export type InProcessPubSub = {
  open(args: ClientPubSubArgs, client: SocketClient): PubSub;
  dispose(): Promise<void>;
};

function serverMux(kernel: HarnessKernel) {
  const { servers, net, primaryEnv } = kernel;
  const tokens = new Map<string, string | undefined>();
  const server = () => {
    const id = present(
      servers.ids().find((candidate) => !net.isCrashed(candidate)),
      'a running server'
    );
    return present(servers.get(id), 'server for live requests').app;
  };
  const telemetryEnv = { ...primaryEnv, now: primaryEnv.clock.now };
  return {
    mux: createAppMuxHandler({
      reserveOpponentSearch: true,
      isEnabledFor: (identity) =>
        isMuxEnabledForSubject(identity, primaryEnv.featureFlags ?? {}),
      tokenFor: (id) => tokens.get(id),
      setToken: (id, token) => {
        if (tokens.has(id)) tokens.set(id, token);
      },
      deleteToken: (id) => tokens.delete(id),
      verifySession: (identity, token) =>
        verifyServerSession(server(), identity, token),
      // The app binds each internal operation to this particular Request.
      dispatch: async (request) => server().fetch(request),
      ingestTelemetry: (signal, payload) =>
        ingestBrowserTelemetrySample({ env: telemetryEnv, signal, payload }),
    }),
    onMuxOpen: (id: string, _identity: unknown, request: Request) => {
      tokens.set(id, extractMuxBearerToken(request));
    },
    onMuxClose: (id: string) => tokens.delete(id),
  };
}

// Server deliveries can outlive a client. Finish admitted work before the
// database closes, including when no further virtual time will pass.
function socketWork(timers: Timers) {
  const waiting = new Map<unknown, () => void>();
  const running = new Set<Promise<void>>();
  let stopping = false;
  let failure: unknown;
  return {
    get stopping() {
      return stopping;
    },
    timers: {
      setTimeout(fn: () => void, ms: number) {
        if (stopping) return queueMicrotask(fn);
        const handle = timers.setTimeout(() => {
          waiting.delete(handle);
          fn();
        }, ms);
        waiting.set(handle, fn);
        return handle;
      },
      clearTimeout(handle: unknown) {
        waiting.delete(handle);
        timers.clearTimeout(handle);
      },
    },
    run(task: Promise<void>) {
      running.add(task);
      void task
        .catch((error: unknown) => {
          failure ??= error;
        })
        .finally(() => running.delete(task));
    },
    async drain() {
      stopping = true;
      for (const [handle, finish] of waiting) {
        timers.clearTimeout(handle);
        finish();
      }
      waiting.clear();
      while (running.size > 0) await Promise.allSettled(running);
      if (failure !== undefined) throw failure;
    },
  };
}

export function createInProcessPubSub(
  kernel: HarnessKernel,
  options: InProcessPubSubOptions
): InProcessPubSub {
  const { servers, serverSql, pubSubBus, timers, net, appBuilds } = kernel;
  const now = kernel.primaryEnv.clock.now;
  const logger = createLogger({ name: 'harness:pubsub', now });
  const work = socketWork(timers);
  let nextConnection = 0;
  let nextUpgrade = 0;
  const host = createHubHost({
    ...serverMux(kernel),
    now,
    logger,
    createId: () => String(++nextConnection),
    upgradeHeader: PUBSUB_UPGRADE_HEADER,
    positions: {
      timers: work.timers,
      read: async (topics) =>
        work.stopping ? {} : readTopicPositions(serverSql.sqlClient, topics),
      onFailure: (error) =>
        logger.warn('topic position read failed', { error: String(error) }),
    },
  });
  servers.setPubSubNamespace(host.namespace);
  const unlisten = pubSubBus.onPublish((topic, encoded) => {
    work.run(host.publishDirect(topic, JSON.parse(encoded)));
  });
  const socketHost = {
    ...options,
    host,
    net,
    appBuilds,
    timers,
    run: work.run,
    nextTicket: () => String(++nextUpgrade),
  };
  const clients = new Set<PubSub>();
  return {
    open(args, client) {
      const link = createLazyWebSocketPubSub(
        async () =>
          createWebSocketPubSub({
            ...args,
            url: pubsubSocketUrl(args.url, HARNESS_SERVER_URL),
            openSocket: inProcessSocket(socketHost, client),
          }),
        args
      );
      // The socket itself places subscriptions from suback and seen. Expose
      // only named live requests so normal sync and presence still use HTTP.
      const events: PubSub = {
        publish: link.publish,
        subscribe: link.subscribe,
        status: link.status,
        connection: () => link.connection?.() ?? null,
        look: async (how) => (await link.look?.(how)) ?? false,
        onStatus: link.onStatus,
        get liveRequest() {
          return link.liveRequest;
        },
        close() {
          clients.delete(events);
          link.close();
        },
      };
      clients.add(events);
      return events;
    },
    async dispose() {
      unlisten();
      servers.setPubSubNamespace(undefined);
      for (const client of clients) client.close();
      await work.drain();
    },
  };
}
