import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import {
  AUTH_STATUSES,
  HOLD_TRAFFIC,
  HTTP_FAULTS,
  SCHEMA_VARIANTS,
  SKEW_MS_VALUES,
  STORAGE_TAMPERS,
} from './catalog';
import { deviceCommands } from './device-commands';
import { oweRestart, prepareRestart } from './pool-support';
import { pool } from './sync-actions';
import { clientIds } from './sync-observations';
import type { SyncWorld } from './sync-writes';
import { write } from './sync-writes';
import type { HarnessTraffic } from './traffic';
import type { BootedHarnessKernel } from './types';

export type SyncAction = CatalogAction<SyncWorld>;

type Refinement<A extends unknown[]> = (
  action: Action<SyncWorld, A>
) => Action<SyncWorld, A>;

const SERVER = 'server';

const REQUESTS: readonly HarnessTraffic[] = ['sync'];

const nodes = (world: SyncWorld): readonly string[] => [
  ...clientIds(world),
  SERVER,
];

const isOnline = ({ clients }: SyncWorld, device: string): boolean =>
  clients.get(device)?.lifecycle.lifecycle.isOnline() === true;

const isVisible = ({ clients }: SyncWorld, device: string): boolean =>
  clients.get(device)?.lifecycle.lifecycle.isForeground() === true;

const isConnected = ({ clients }: SyncWorld, device: string): boolean =>
  clients.get(device)?.connection() !== 'disconnected';

const isPaused = (
  { runtime }: SyncWorld,
  device: string,
  traffic: HarnessTraffic
): boolean =>
  runtime.kernel.network.heldSummary().includes(`${device}:${traffic}`);

const isCut = ({ session }: SyncWorld, device: string): boolean =>
  session.network
    .partitions()
    .some((ends) => ends.some((end) => end.includes(device)));

const isLossy = ({ runtime }: SyncWorld, device: string): boolean =>
  runtime.kernel.network.getNodeFaults(device, 'sync') !== undefined;

const keepsItsDatabase = ({ runtime }: SyncWorld, device: string): boolean =>
  !runtime.owed.fresh.has(device);

const signInOf = (
  { clients, runtime: { kernel } }: SyncWorld,
  device: string
): string =>
  kernel.outdatedTabs.has(device)
    ? 'upgrade_required'
    : (kernel.authStatusByDevice.get(clients.get(device)?.deviceId ?? '') ??
      'valid');

const onDevicesThat =
  (fits: (world: SyncWorld, device: string) => boolean): Refinement<[string]> =>
  (action) => {
    const fitting = (world: SyncWorld) =>
      clientIds(world).filter((device) => fits(world, device));
    return defineAction<SyncWorld, [string]>({
      name: action.name,
      weight: action.weight,
      enabled: (world) => fitting(world).length > 0,
      sample: (world) => gen(fc.tuple(fc.constantFrom(...fitting(world)))),
      act: async (world, device) => {
        if (fits(world, device)) await action.act(world, device);
      },
    });
  };

const withValuesThat =
  <Value>(
    places: (world: SyncWorld) => readonly string[],
    values: readonly Value[],
    fits: (world: SyncWorld, place: string, value: Value) => boolean
  ): Refinement<[string, Value]> =>
  (action) => {
    const fitting = (world: SyncWorld) =>
      places(world).flatMap((place) =>
        values
          .filter((value) => fits(world, place, value))
          .map((value): [string, Value] => [place, value])
      );
    return defineAction<SyncWorld, [string, Value]>({
      name: action.name,
      weight: action.weight,
      enabled: (world) => fitting(world).length > 0,
      sample: (world) => gen(fc.constantFrom(...fitting(world))),
      act: async (world, place, value) => {
        if (fits(world, place, value)) await action.act(world, place, value);
      },
    });
  };

function enginesOnTheSameDatabase(
  { clients, runtime: { kernel } }: SyncWorld,
  device: string
): readonly string[] {
  const databaseOf = (id: string) =>
    clients.get(id)?.dbBundle.raw ?? kernel.metas.get(id)?.lastDbBundle?.raw;
  const database = databaseOf(device);
  return [...kernel.metas.keys()].filter(
    (id) => id !== device && databaseOf(id) === database
  );
}

const deletesTheDatabase =
  <A extends unknown[]>(deletes: (args: A) => boolean): Refinement<A> =>
  (action) => ({
    ...action,
    act: async (world, ...args) => {
      const [device] = args;
      const sharing =
        typeof device === 'string' && deletes(args)
          ? enginesOnTheSameDatabase(world, device)
          : [];
      await action.act(world, ...args);
      for (const id of sharing) oweRestart(world, id, { fresh: true });
    },
  });

type Process = (kernel: BootedHarnessKernel) => object;

export const theServer: Process = ({ server }) => server;
export const thePushService: Process = ({ broker }) => broker;

export const isDown = (
  { stopped, runtime }: SyncWorld,
  process: Process
): boolean => stopped.has(process(runtime.kernel));

const stops =
  (process: Process): Refinement<[]> =>
  (action) => ({
    ...action,
    enabled: (world) => !isDown(world, process),
    act: async (world, ...args) => {
      await action.act(world, ...args);
      world.stopped.add(process(world.runtime.kernel));
    },
  });

const REPAIR_WEIGHT = 5;

const repairs =
  <A extends unknown[]>(refinement: Refinement<A>): Refinement<A> =>
  (action) =>
    refinement({
      ...action,
      weight: async (world) => REPAIR_WEIGHT * (await action.weight(world)),
    });

const starts =
  <A extends unknown[] = []>(process: Process): Refinement<A> =>
  (action) => ({
    ...action,
    weight: (world) => (isDown(world, process) ? REPAIR_WEIGHT : 1),
  });

const MOST_ENGINES = 4;

function nextEngine({ runtime: { kernel } }: SyncWorld): string {
  const numbers = [...kernel.metas.keys()]
    .filter((id) => /^c\d+$/u.test(id))
    .map((id) => Number(id.slice(1)));
  return `c${String(Math.max(-1, ...numbers) + 1)}`;
}

const opensAnotherTab: Refinement<[string, string]> = (action) =>
  defineAction<SyncWorld, [string, string]>({
    name: action.name,
    enabled: ({ clients }) => clients.size > 0 && clients.size < MOST_ENGINES,
    sample: (world) =>
      gen(
        fc.tuple(
          fc.constant(nextEngine(world)),
          fc.constantFrom(...clientIds(world))
        )
      ),
    act: async (world, engine, donor) => {
      if (world.runtime.kernel.metas.has(engine)) return;
      await prepareRestart(world);
      await action.act(world, engine, donor);
    },
  });

const changesTheSignIn = withValuesThat(
  clientIds,
  AUTH_STATUSES,
  (world, device, status) => signInOf(world, device) !== status
);

const reliable = (world: SyncWorld) =>
  clientIds(world).filter((id) => !isLossy(world, id));

export const syncCommands = {
  ...pool,
  offline: onDevicesThat(isOnline)(pool.offline),
  online: repairs(onDevicesThat((world, device) => !isOnline(world, device)))(
    pool.online
  ),
  background: onDevicesThat(isVisible)(pool.background),
  foreground: repairs(
    onDevicesThat((world, device) => !isVisible(world, device))
  )(pool.foreground),
  disconnect: onDevicesThat(isConnected)(pool.disconnect),
  connect: repairs(
    onDevicesThat(
      (world, device) =>
        !isConnected(world, device) || world.runtime.owed.restart.has(device)
    )
  )(pool.connect),
  freeze: onDevicesThat((world, device) => !isPaused(world, device, 'sync'))(
    pool.freeze
  ),
  thaw: repairs(
    onDevicesThat((world, device) => isPaused(world, device, 'sync'))
  )(pool.thaw),
  failNextOpen: onDevicesThat(
    ({ runtime }, device) => !runtime.kernel.failNextOpenClients.has(device)
  )(pool.failNextOpen),
  partition: withValuesThat(
    clientIds,
    REQUESTS,
    (world, device) => !isCut(world, device)
  )(pool.partition),
  setFaults: {
    ...pool.setFaults,
    enabled: (world: SyncWorld) => reliable(world).length > 0,
    sample: (world: SyncWorld) =>
      gen(
        fc.tuple(
          fc.constantFrom(...reliable(world)),
          fc.constantFrom(...REQUESTS)
        )
      ),
  },
  pauseNetwork: withValuesThat(
    clientIds,
    HOLD_TRAFFIC,
    (world, device, traffic) => !isPaused(world, device, traffic)
  )(pool.pauseNetwork),
  resumeNetwork: repairs(
    withValuesThat(
      clientIds,
      HOLD_TRAFFIC,
      (world, device, traffic) =>
        isPaused(world, device, traffic) ||
        (traffic === 'sync' && isCut(world, device))
    )
  )(pool.resumeNetwork),
  restoreNetwork: repairs<[]>((action) => action)(pool.restoreNetwork),
  skew: withValuesThat<number>(
    nodes,
    SKEW_MS_VALUES,
    ({ runtime }, node, ms) => runtime.kernel.clockSkew.get(node) !== ms
  )(pool.skew),
  auth: deletesTheDatabase<[string, (typeof AUTH_STATUSES)[number]]>(
    ([, status]) => status === 'revoked'
  )(changesTheSignIn(pool.auth)),
  restart: deletesTheDatabase<[string]>(() => true)(pool.restart),
  restartWithSchema: withValuesThat<string>(
    clientIds,
    SCHEMA_VARIANTS,
    keepsItsDatabase
  )(pool.restartWithSchema),
  tamperLocalStorage: withValuesThat(
    clientIds,
    STORAGE_TAMPERS,
    keepsItsDatabase
  )(pool.tamperLocalStorage),
  addPeerEngine: opensAnotherTab(pool.addPeerEngine),
  serverCrash: stops(theServer)(pool.serverCrash),
  serverRestart: starts(theServer)(pool.serverRestart),
  brokerCrash: stops(thePushService)(pool.brokerCrash),
  brokerRestart: starts<['keepNetwork'?]>(thePushService)(pool.brokerRestart),
  ...deviceCommands,
  write,
};

export const SYNC_TARGET_ACTIONS: readonly SyncAction[] =
  Object.values(syncCommands);

const REQUEST_FAULTS = [...new Set(HTTP_FAULTS.map(({ kind }) => kind))];

export function observeTroubles(world: SyncWorld): Observation {
  const { kernel } = world.runtime;
  const devices = clientIds(world);
  const count = (is: (device: string) => boolean) => devices.filter(is).length;
  return {
    offline: count((device) => !isOnline(world, device)),
    hidden: count((device) => !isVisible(world, device)),
    cut: count((device) => isCut(world, device)),
    lossy: count((device) => isLossy(world, device)),
    paused: kernel.network.heldSummary().length,
    signedOut: count((device) => signInOf(world, device) !== 'valid'),
    failingOpens: kernel.failNextOpenClients.size,
    failingRequests: count((device) =>
      REQUEST_FAULTS.some(
        (kind) => kernel.faults.peekHttpFault(device, kind) !== undefined
      )
    ),
    wrongClocks: nodes(world).filter((node) => kernel.clockSkew.get(node) !== 0)
      .length,
    serverIsDown: isDown(world, theServer),
    pushServiceIsDown: isDown(world, thePushService),
  };
}
