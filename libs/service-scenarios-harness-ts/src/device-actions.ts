import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import type { ScenarioStep } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { CatalogAction } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import {
  AUTH_STATUSES,
  CORRUPTION_VARIANTS,
  HARNESS_PBT_CRASH_EVENTS,
  HOLD_TRAFFIC,
  HTTP_FAULTS,
  pubsubFaults,
  SCHEMA_VARIANTS,
  SKEW_MS_VALUES,
  STORAGE_PRESSURES,
  STORAGE_TAMPERS,
} from '@pkgs/sync-engine-harness-ts/catalog';
import { exampleApp } from '@pkgs/sync-engine-harness-ts/example-app-app';
import {
  oweRestart,
  prepareRestart,
} from '@pkgs/sync-engine-harness-ts/pool-support';
import { SYNC_POOL_ACTIONS } from '@pkgs/sync-engine-harness-ts/sync-actions';
import { clientIds } from '@pkgs/sync-engine-harness-ts/sync-observations';
import type { HarnessTraffic } from '@pkgs/sync-engine-harness-ts/traffic';
import type { BootedHarnessKernel } from '@pkgs/sync-engine-harness-ts/types';
import fc from 'fast-check';
import type { SyncWorld } from './sync-writes';
import { SHARED_NOTES } from './sync-writes';

export type SyncAction = CatalogAction<SyncWorld>;

type Refinement = (action: SyncAction) => SyncAction;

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
  (fits: (world: SyncWorld, device: string) => boolean): Refinement =>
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
  ): Refinement =>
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
  (deletes: (args: readonly unknown[]) => boolean): Refinement =>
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
  (process: Process): Refinement =>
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
  (refinement: Refinement): Refinement =>
  (action) =>
    refinement({
      ...action,
      weight: async (world) => REPAIR_WEIGHT * (await action.weight(world)),
    });

const starts =
  (process: Process): Refinement =>
  (action) => ({
    ...action,
    weight: (world) => (isDown(world, process) ? REPAIR_WEIGHT : 1),
  });

const MOST_ENGINES = 4;

function nextEngine({ runtime: { kernel } }: SyncWorld): string {
  const numbers = [...kernel.metas.keys()].map((id) => Number(id.slice(1)));
  return `c${String(Math.max(-1, ...numbers) + 1)}`;
}

const opensAnotherTab: Refinement = (action) =>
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

const REFINEMENTS: Readonly<Record<string, Refinement>> = {
  offline: onDevicesThat(isOnline),
  online: repairs(onDevicesThat((world, device) => !isOnline(world, device))),
  background: onDevicesThat(isVisible),
  foreground: repairs(
    onDevicesThat((world, device) => !isVisible(world, device))
  ),
  disconnect: onDevicesThat(isConnected),
  connect: repairs(
    onDevicesThat(
      (world, device) =>
        !isConnected(world, device) || world.runtime.owed.restart.has(device)
    )
  ),
  freeze: onDevicesThat((world, device) => !isPaused(world, device, 'sync')),
  thaw: repairs(
    onDevicesThat((world, device) => isPaused(world, device, 'sync'))
  ),
  failNextOpen: onDevicesThat(
    ({ runtime }, device) => !runtime.kernel.failNextOpenClients.has(device)
  ),
  partition: withValuesThat(
    clientIds,
    REQUESTS,
    (world, device) => !isCut(world, device)
  ),
  setFaults: withValuesThat(
    clientIds,
    REQUESTS,
    (world, device) => !isLossy(world, device)
  ),
  pauseNetwork: withValuesThat(
    clientIds,
    HOLD_TRAFFIC,
    (world, device, traffic) => !isPaused(world, device, traffic)
  ),
  resumeNetwork: repairs(withValuesThat(clientIds, HOLD_TRAFFIC, isPaused)),
  restoreNetwork: repairs((action) => action),
  skew: withValuesThat(
    nodes,
    SKEW_MS_VALUES,
    ({ runtime }, node, ms) => runtime.kernel.clockSkew.get(node) !== ms
  ),
  auth: (action) =>
    deletesTheDatabase(([, status]) => status === 'revoked')(
      changesTheSignIn(action)
    ),
  restart: deletesTheDatabase(() => true),
  restartWithSchema: withValuesThat(
    clientIds,
    SCHEMA_VARIANTS,
    keepsItsDatabase
  ),
  tamperLocalStorage: withValuesThat(
    clientIds,
    STORAGE_TAMPERS,
    keepsItsDatabase
  ),
  addPeerEngine: opensAnotherTab,
  serverCrash: stops(theServer),
  serverRestart: starts(theServer),
  brokerCrash: stops(thePushService),
  brokerRestart: starts(thePushService),
};

function refined(pool: readonly SyncAction[]): readonly SyncAction[] {
  const names = new Set(pool.map(({ name }) => name));
  const unknown = Object.keys(REFINEMENTS).filter((name) => !names.has(name));
  assert.ok(
    unknown.length === 0,
    `the sync pool no longer has these actions: ${unknown.join(', ')}`
  );
  return pool.map((action) => REFINEMENTS[action.name]?.(action) ?? action);
}

export const SYNC_TARGET_ACTIONS: readonly SyncAction[] =
  refined(SYNC_POOL_ACTIONS);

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

const FIRST_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  publishFault: [1, 2, 'next'],
  pruneServerArtifacts: [-1_000_000],
  armPubsubFault: [
    ...pubsubFaults(exampleApp.pack.fuzzDropTopic),
    ...CORRUPTION_VARIANTS.map((variant) => ({
      kind: 'corruptPubsubPayload',
      variant,
    })),
  ],
};

const SECOND_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  partition: REQUESTS,
  setFaults: REQUESTS,
  pauseNetwork: HOLD_TRAFFIC,
  resumeNetwork: HOLD_TRAFFIC,
  armHttpFault: HTTP_FAULTS,
  armCrashAt: HARNESS_PBT_CRASH_EVENTS,
  auth: AUTH_STATUSES,
  restartWithSchema: SCHEMA_VARIANTS,
  skew: SKEW_MS_VALUES,
  tamperLocalStorage: STORAGE_TAMPERS,
  armStoragePressure: STORAGE_PRESSURES,
};

const FIELD_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  note: SHARED_NOTES,
  mutation: Object.keys(exampleApp.pack.mutationRegistry),
  name: Object.keys(exampleApp.serverOps ?? {}),
};

const DEVICE_FIELDS: readonly string[] = ['by', 'clientId'];

const isNode = (value: unknown): boolean =>
  typeof value === 'string' && /^(?:c\d+|server)$/u.test(value);

const isOneOf = (value: unknown, values: readonly unknown[] | undefined) =>
  values === undefined ||
  values.some((known) => JSON.stringify(known) === JSON.stringify(value));

const hasKnownFields = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  Object.entries(value).every(([field, given]) =>
    DEVICE_FIELDS.includes(field)
      ? isNode(given)
      : isOneOf(given, FIELD_VALUES[field])
  );

export function isSyncStep({ action, args }: ScenarioStep): boolean {
  const [first, second] = args;
  const namesNode =
    typeof first !== 'string' ||
    FIRST_VALUES[action] !== undefined ||
    isNode(first);
  return (
    namesNode &&
    isOneOf(first, FIRST_VALUES[action]) &&
    isOneOf(second, SECOND_VALUES[action]) &&
    hasKnownFields(first)
  );
}
