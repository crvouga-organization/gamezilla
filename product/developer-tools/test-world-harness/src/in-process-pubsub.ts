import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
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
import {
  resolveServerPubSubGrants,
  verifyServerSession,
} from '@product/app-root-server/mux-session';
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
      refreshGrants: (identity, token) =>
        resolveServerPubSubGrants(server(), identity, token),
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

const MAX_DRAIN_PASSES = 10_000;

function socketWork(timers: Timers) {
  const waiting = new Map<unknown, () => void>();
  const running = new Set<Promise<void>>();
  let stopping = false;
  const failures: unknown[] = [];
  return {
    get stopping() {
      return stopping;
    },
    timers: {
      setTimeout(fn: () => void, ms: number) {
        if (stopping) {
          queueMicrotask(fn);
          return undefined;
        }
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
          failures.push(error);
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
      for (let pass = 0; running.size > 0 && pass < MAX_DRAIN_PASSES; pass++)
        await Promise.allSettled(running);
      assert.ok(running.size === 0, 'socket work finishes while stopping');
      if (failures.length > 0)
        throw new AggregateError(failures, 'socket work failed');
    },
  };
}

function liveEventsOnly(link: PubSub, onClose: (events: PubSub) => void) {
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
      onClose(events);
      link.close();
    },
  };
  return events;
}

function createWorldHub(
  kernel: HarnessKernel,
  work: ReturnType<typeof socketWork>
) {
  const now = kernel.primaryEnv.clock.now;
  const logger = createLogger({ name: 'harness:pubsub', now });
  let nextConnection = 0;
  return createHubHost({
    ...serverMux(kernel),
    now,
    logger,
    createId: () => String(++nextConnection),
    upgradeHeader: PUBSUB_UPGRADE_HEADER,
    positions: {
      timers: work.timers,
      read: async (topics) =>
        work.stopping
          ? {}
          : readTopicPositions(kernel.serverSql.sqlClient, topics),
      onFailure: (error) =>
        logger.warn('topic position read failed', { error: String(error) }),
    },
  });
}

export function createInProcessPubSub(
  kernel: HarnessKernel,
  options: InProcessPubSubOptions
): InProcessPubSub {
  const { servers, pubSubBus, timers, net, appBuilds } = kernel;
  const work = socketWork(timers);
  let nextUpgrade = 0;
  const host = createWorldHub(kernel, work);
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
        () =>
          Promise.resolve(
            createWebSocketPubSub({
              ...args,
              url: pubsubSocketUrl(args.url, HARNESS_SERVER_URL),
              openSocket: inProcessSocket(socketHost, client),
            })
          ),
        args
      );
      const events = liveEventsOnly(link, (closed) => clients.delete(closed));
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
