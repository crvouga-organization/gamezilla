import type { PageState } from '@platform/clock-shared/simulated-page';
import { createLogger } from '@platform/logger-shared/logger';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { Client } from '@product/app-root-client/create-client';
import { createClient } from '@product/app-root-client/create-client';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import type { HarnessBrowser } from './browser';
import { browserLookup } from './browser';
import { type DevicePage, makeHarnessClientEnv } from './client-env';
import { createHarnessClientNamespaces } from './client-namespace';
import { clearHarnessClientSql } from './client-sql';
import type { Harness, HarnessKernel } from './create-harness';
import { serverHandles } from './harness-server-handles';
import { addHarnessIdpAccounts } from './idp';
import { answersForAnyone } from './release';
import type { HarnessSql } from './sql-types';

async function disposeHarness(args: {
  readonly kernel: HarnessKernel;
  readonly liveClients: Map<string, Client>;
  readonly clientSql: Map<string, HarnessSql>;
}): Promise<void> {
  const { kernel } = args;
  if (kernel.disposed.value) return;
  kernel.net.dispose();
  kernel.deviceDataDelays.stop();
  for (const live of args.liveClients.values()) await live.close();
  args.liveClients.clear();
  await kernel.inProcessPubSub?.dispose();
  await kernel.servers.drainAll();
  kernel.disposed.value = true;
  kernel.servers.stopAll();
  kernel.roomNode.dispose();
  kernel.teamRules.dispose();
  for (const handle of args.clientSql.values()) await handle.disconnect();
  args.clientSql.clear();
  await kernel.billing?.dispose();
  kernel.notifications.dispose();
  await kernel.serverSql.disconnect();
}

function createClientEnvs(args: {
  readonly kernel: HarnessKernel;
  readonly clientSql: Map<string, HarnessSql>;
  readonly browsers: Map<string, HarnessBrowser>;
  readonly pages: Map<string, DevicePage>;
  readonly clientNamespace: (id: string) => string;
}): (id: string) => Promise<ClientEnv> {
  const { kernel, clientSql, browsers, pages, clientNamespace } = args;
  const clientEnvs = new Map<string, ClientEnv>();
  return (id) => {
    const namespace = clientNamespace(id);
    const cached = clientEnvs.get(namespace);
    if (cached !== undefined) return Promise.resolve(cached);
    addHarnessIdpAccounts(kernel.idps, id);
    const built = makeHarnessClientEnv(
      { ...kernel, serverIds: () => kernel.servers.ids() },
      { id, clientSql, namespace }
    );
    browsers.set(id, built.browser);
    pages.set(id, built.page);
    clientEnvs.set(namespace, built.env);
    return Promise.resolve(built.env);
  };
}

function liveClientMethods(args: {
  readonly kernel: HarnessKernel;
  readonly client: (id: string) => Promise<ClientEnv>;
  readonly liveClients: Map<string, Client>;
  readonly pages: ReadonlyMap<string, DevicePage>;
}) {
  const { kernel, client, liveClients, pages } = args;
  const { session } = kernel;
  const logger = createLogger({
    name: 'harness-clients',
    now: () => session.ports.clock.now(),
  });
  return {
    async spawnClient(id: string, env?: ClientEnv): Promise<Client> {
      const existing = liveClients.get(id);
      if (existing !== undefined) return existing;
      const resolvedEnv = env ?? (await client(id));
      const offlineController = createOfflineNetworkController(
        resolvedEnv.kv,
        createLogger({
          name: `harness-${id}:offline-network`,
          now: () => session.ports.clock.now(),
        })
      );
      await offlineController.ready();
      const live = createClient(resolvedEnv, {
        subs: kernel.composition.clients,
        loadApp: () => Promise.resolve(kernel.composition.app),
        releasedAnswers: (site) =>
          answersForAnyone(kernel.composition, kernel.released.current, site),
        offlineController,
      });
      liveClients.set(id, live);
      return live;
    },
    async dropClient(id: string): Promise<void> {
      const live = liveClients.get(id);
      if (live === undefined) return;
      liveClients.delete(id);
      pages.get(id)?.runFreely();
      const slowAgain = kernel.deviceDataDelays.suspend(id);
      await live.close().catch((error: unknown) => {
        logger.warn('harness client did not close cleanly', {
          id,
          cause: String(error),
        });
      });
      slowAgain();
      pages.get(id)?.turn('shown');
    },
    clientIds: () => [...liveClients.keys()],
  };
}

function deviceHooks(kernel: HarnessKernel) {
  return {
    setAccountReadyDelay: (id: string, delayMs: number) => {
      kernel.accountReadyDelays.set(id, delayMs);
    },
    setDeviceDataDelay: (id: string, delayMs: number) => {
      kernel.deviceDataDelays.set(id, delayMs);
    },
    onDeviceData: kernel.deviceDataDelays.onRoundTrip,
    damageDeviceData: (id: string) => {
      kernel.unusableDeviceData.add(id);
    },
    unansweredServerRequests: () => kernel.serverEgress.unanswered(),
  };
}

function clientControlMethods(args: {
  readonly kernel: HarnessKernel;
  readonly clientSql: Map<string, HarnessSql>;
  readonly pages: Map<string, DevicePage>;
  readonly namespaces: ReturnType<typeof createHarnessClientNamespaces>;
  readonly dropClient: (id: string) => Promise<void>;
}) {
  return {
    bumpClientEpoch: args.namespaces.bump,
    async resetClient(id: string): Promise<void> {
      await args.dropClient(id);
      await clearHarnessClientSql(args.clientSql, id);
      args.kernel.unusableDeviceData.delete(id);
      args.kernel.deviceDataDelays.set(id, 0);
      args.pages.delete(id);
      args.namespaces.bump(id);
    },
    turnPage(id: string, next: PageState): void {
      args.pages.get(id)?.turn(next);
    },
    setClientWindowFocused(id: string, focused: boolean): void {
      args.pages.get(id)?.setFocused(focused);
    },
  };
}

function networkMethods({
  net,
}: HarnessKernel): Pick<Harness, 'crash' | 'heal' | 'partition' | 'restart'> {
  return {
    crash: (id) => net.crash(id),
    restart: (id) => net.restart(id),
    partition: (a, b) => net.partition(a, b),
    heal: (a, b) => net.heal(a, b),
  };
}

function releaseMethods({
  appBuilds,
  released,
}: HarnessKernel): Pick<Harness, 'appBuilds' | 'setRelease'> {
  return {
    appBuilds,
    setRelease: (next) => {
      released.current = next;
    },
  };
}

export function createHarnessHandle(kernel: HarnessKernel): Harness {
  const { session, net, pubSubBus, serverSql, roomNode, servers, idps } =
    kernel;
  const clientSql = new Map<string, HarnessSql>();
  const browsers = new Map<string, HarnessBrowser>();
  const pages = new Map<string, DevicePage>();
  const liveClients = new Map<string, Client>();
  const namespaces = createHarnessClientNamespaces();
  const client = createClientEnvs({
    kernel,
    clientSql,
    browsers,
    pages,
    clientNamespace: namespaces.namespace,
  });
  const liveMethods = liveClientMethods({
    kernel,
    client,
    liveClients,
    pages,
  });
  const controls = clientControlMethods({
    kernel,
    clientSql,
    pages,
    namespaces,
    dropClient: liveMethods.dropClient,
  });
  return {
    session,
    clientNamespace: namespaces.namespace,
    composition: kernel.composition,
    server: kernel.primaryEnv,
    clock: session.ports.clock,
    scheduler: session.scheduler.underlying,
    pubSubBus,
    net,
    loadBalancer: kernel.loadBalancer,
    idps,
    billing: kernel.billing,
    notifications: kernel.notifications,
    emulators: kernel.emulators,
    teamRules: kernel.teamRules,
    client,
    browser: browserLookup(browsers),
    ...serverHandles(servers, net),
    ...liveMethods,
    ...controls,
    ...releaseMethods(kernel),
    ...deviceHooks(kernel),
    ...networkMethods(kernel),
    dispose: () => disposeHarness({ kernel, liveClients, clientSql }),
    roomNode,
    serverSql,
    clientSql: (id) => clientSql.get(id),
    setRoomNamespace: servers.setRoomNamespace,
    setPubSubNamespace: servers.setPubSubNamespace,
  };
}
