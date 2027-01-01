import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import type { Clock } from '@platform/clock-shared/types';
import type {
  DeviceDatabase,
  Disk,
} from '@platform/device-model-harness/device-disk';
import {
  leaveDisk,
  openDisk,
} from '@platform/device-model-harness/device-disk';
import type { DeviceLink } from '@platform/device-model-harness/device-link';
import type { Life } from '@platform/device-model-harness/life';
import { timersOf, whileAlive } from '@platform/device-model-harness/life';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import sql from '@platform/sql-shared/sql';
import {
  createMutationClient,
  type MutationClient,
} from '@platform/sync-engine-client/create-mutation-client';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type {
  MutateResult,
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import { awaitMutationVerdict } from '@platform/sync-engine-snapshots-client/mutation-status';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { pubsubSocketUrl } from '@product/app-env-client/create-client-pubsub';
import { createAppLocalSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { canSubscribeToTopic } from '@product/app-module-shared/sync';
import { APP } from '@product/app-shell-shared/app-subs';
import { releasePubSubUrlForDatabase } from '@product/app-sync-shared/pubsub-url-holder';
import { createAlwaysOwnerSyncLease } from '@product/app-sync-shared/sync-lease-port';
import { localSyncActor } from '@product/auth-shared/auth-context';
import type { Device } from '@product/command-contents-harness/people';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ORIGIN } from '@product/product-server-harness/requests';
import type { Parts } from '@product/product-server-harness/stage';

const MODERATION = shippedModerationRules();
const NO_BODY = 204;

type App = Parts['app'];

const commandsOf = new WeakMap<App['mutations'], Promise<MutationRegistry>>();
const modules: { pending: Promise<void> | null } = { pending: null };

function registryOf(app: App): Promise<MutationRegistry> {
  const known = commandsOf.get(app.mutations);
  if (known !== undefined) return known;
  const commands = Promise.resolve(app.mutations()).then(
    withFrameworkMutations
  );
  commandsOf.set(app.mutations, commands);
  return commands;
}

async function loadModules(): Promise<void> {
  await registryOf(APP);
  await prefetchDeferred();
}

export function everyModuleIsLoaded(): Promise<void> {
  modules.pending ??= loadModules();
  return modules.pending;
}

export type Installation = {
  readonly session: Session;
  readonly clock: Clock;
  readonly device: Device;
  readonly token: () => string | null;
  readonly disk: Disk;
  readonly parts: Pick<Parts, 'app' | 'onDevice' | 'askAgainMs'>;
};

export type DeviceApp = {
  readonly engine: SyncEngine;
  readonly database: DeviceDatabase;
  readonly link: DeviceLink;
  readonly life: Life;
  readonly show: (isShown: boolean) => void;
  readonly give: (name: string, args: unknown) => Promise<Given>;
  readonly kill: () => void;
};

export type Given = {
  readonly outcome: Promise<MutateResult>;
};

type Opened = Installation & {
  readonly life: Life;
  readonly link: DeviceLink;
  readonly database: DeviceDatabase;
  readonly databaseName: string;
};

function envOf({ session, clock, device, token, parts }: Opened): MutationEnv {
  const { createId } = session.ports;
  return {
    ...localSyncActor({
      accountId: device.member,
      deviceId: device.id,
      userId: device.member,
      sessionToken: token(),
    }),
    now: () => new Date(clock.now()),
    createId,
    contentRules: MODERATION.current(),
    turnGames: parts.app.turnGames,
  };
}

function openEngine(
  opened: Opened,
  show: ReturnType<typeof createControllableLifecycle>
): Promise<SyncEngine> {
  const { session, clock, device, life, link, database, databaseName, token } =
    opened;
  const { app, askAgainMs } = opened.parts;
  const { createId, random } = session.ports;
  const timers = timersOf(life, session.ports.timers);
  return createAppLocalSyncEngine({
    loadApp: () => Promise.resolve(app),
    config: { getApiUrl: () => ORIGIN },
    fetchFn: async (input, init) => {
      const { status, text } = await link.send(
        new Request(String(input), init)
      );
      return new Response(status === NO_BODY ? null : text, {
        status,
        headers: { 'content-type': 'application/json' },
      });
    },
    userId: device.member,
    databaseName,
    getFreshAuthToken: () => Promise.resolve(token()),
    auth: {
      getAccountId: () => device.member,
      getDeviceId: () => device.id,
      getSessionToken: token,
    },
    clock,
    timers,
    ...(askAgainMs === undefined ? {} : { reconcileIntervalMs: askAgainMs }),
    createId,
    random,
    network: link.network,
    lifecycle: show.lifecycle,
    moderation: MODERATION,
    loadMutationRegistry: () => registryOf(app),
    openSqlClient: () => Promise.resolve(database),
    syncLease: createAlwaysOwnerSyncLease(),
    canSubscribe: canSubscribeToTopic,
    createPubSub: ({ url, ...options }) =>
      url === ''
        ? null
        : createLazyWebSocketPubSub(async () => {
            await link.download();
            return createWebSocketPubSub({
              ...options,
              url: pubsubSocketUrl(url, ORIGIN),
              openSocket: link.openSocket,
            });
          }, options),
  });
}

function listenOnceTheAddressIsKnown(engine: SyncEngine): void {
  const address = engine.watch(
    sql<{ id: string }>`
      SELECT id FROM client_config
      WHERE id = ${ClientConfigKey.pubsubUrl} AND deleted_at IS NULL
    `
  );
  const state = { isKnown: false };
  const look = (): void => {
    const isKnown = address.getSnapshot().length > 0;
    if (isKnown && !state.isKnown) engine.ensurePush();
    state.isKnown = isKnown;
  };
  address.subscribe(look);
  look();
}

const TAKEN_WITHIN_MS = 1_000;

type Desk = {
  readonly later: (work: () => void) => void;
  readonly registry: MutationRegistry;
  readonly commands: MutationClient;
  readonly heard: { queued: (() => void) | null };
};

async function openDesk(opened: Opened, engine: SyncEngine): Promise<Desk> {
  const { session, device, parts } = opened;
  const heard: Desk['heard'] = { queued: null };
  const registry = await registryOf(parts.app);
  const commands = createMutationClient({
    db: engine.db,
    registry,
    env: envOf(opened),
    ids: { clientId: device.id },
    createId: session.ports.createId,
    connectivity: { isOnline: () => engine.status.getSnapshot().online },
    awaitVerdict: (id, retryWhile) =>
      awaitMutationVerdict(engine, id, retryWhile),
    onQueued: () => {
      engine.wakeUploads();
      heard.queued?.();
    },
  });
  engine.registerMutationDrain(() => commands.drain());
  const timers = timersOf(opened.life, session.ports.timers);
  const later = (work: () => void): void => {
    timers.setTimeout(work, TAKEN_WITHIN_MS);
  };
  return { later, registry, commands, heard };
}

async function give(
  { later, registry, commands, heard }: Desk,
  life: Life,
  [name, args]: readonly [string, unknown]
): Promise<Given> {
  const mutation = present(registry[name], `a command named ${name}`);
  const isTaken = new Promise<void>((resolve) => {
    heard.queued = resolve;
    later(resolve);
  });
  const outcome = whileAlive(life, () => commands.mutate(mutation, args));
  await Promise.race([isTaken, Promise.allSettled([outcome])]);
  heard.queued = null;
  return { outcome };
}

export async function startApp(
  installation: Installation,
  link: DeviceLink
): Promise<DeviceApp> {
  const { disk, device, parts } = installation;
  const life: Life = { isOver: false };
  const databaseName = `harness_${device.name}`;
  const opening = await openDisk(disk, life);
  const { resetDatabase } = opening;
  const database = { ...parts.onDevice(opening), resetDatabase };
  const opened = { ...installation, life, link, database, databaseName };
  const show = createControllableLifecycle();
  const engine = await openEngine(opened, show);
  await engine.connect();
  listenOnceTheAddressIsKnown(engine);
  const desk = await openDesk(opened, engine);
  return {
    engine,
    database,
    link,
    life,
    show: show.setForeground,
    give: (name, args) => give(desk, life, [name, args]),
    kill: () => {
      life.isOver = true;
      link.end();
      leaveDisk(disk);
      releasePubSubUrlForDatabase(databaseName);
    },
  };
}
