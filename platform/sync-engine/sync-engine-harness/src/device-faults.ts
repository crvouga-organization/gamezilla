import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { AUTH_STATUSES, SKEW_MS_VALUES } from './catalog';
import { HARNESS_SERVER_NODE_ID } from './clock-skew';
import { clientIds } from './sync-observations';
import type { SyncWorld } from './sync-writes';
import { BROKER, SERVER_HTTP, syncEndpoint } from './traffic';

export const nodes = (world: SyncWorld): readonly string[] => [
  ...clientIds(world),
  HARNESS_SERVER_NODE_ID,
];

export const isOnline = ({ clients }: SyncWorld, device: string): boolean =>
  clients.get(device)?.lifecycle.lifecycle.isOnline() === true;

export const isConnected = ({ clients }: SyncWorld, device: string): boolean =>
  clients.has(device) && clients.get(device)?.connection() !== 'disconnected';

export const isCut = ({ kit }: SyncWorld, device: string): boolean =>
  kit.network.isEdgePartitioned(syncEndpoint(device), SERVER_HTTP);

export const keepsItsDatabase = (
  { runtime }: SyncWorld,
  device: string
): boolean => !runtime.owed.fresh.has(device);

export const signInOf = (
  { clients, runtime: { kernel } }: SyncWorld,
  device: string
): string =>
  kernel.outdatedTabs.has(device)
    ? 'upgrade_required'
    : (kernel.authStatusByDevice.get(clients.get(device)?.deviceId ?? '') ??
      'valid');

export const theServer = SERVER_HTTP;
export const thePushService = BROKER;
export type Process = typeof theServer | typeof thePushService;

export const isDown = ({ kit }: SyncWorld, process: Process): boolean =>
  !kit.network.isRegistered(process);

function processFault(world: SyncWorld, process: Process) {
  const down = isDown(world, process);
  return { choices: !down, evidence: down };
}

function storageChoices(world: SyncWorld, devices: readonly string[]) {
  const domain = world.runtime.kernel.domain.tamperDomainRow;
  return devices
    .filter((id) => keepsItsDatabase(world, id))
    .flatMap((id) => {
      const bundle = world.clients.get(id)?.dbBundle;
      return (bundle?.tamperTargets?.(domain) ?? []).map((tamper) => [
        id,
        tamper,
      ]);
    });
}

function settings(
  world: SyncWorld,
  step: ScenarioStep,
  devices: readonly string[]
) {
  const [node, value] = step.args;
  const id = typeof node === 'string' ? node : '';
  const { clockSkew } = world.runtime.kernel;
  return {
    skew: {
      choices: nodes(world).flatMap((device) =>
        SKEW_MS_VALUES.filter((ms) => clockSkew.get(device) !== ms).map(
          (ms) => [device, ms]
        )
      ),
      evidence: nodes(world).includes(id) && clockSkew.get(id) === value,
    },
    auth: {
      choices: devices.flatMap((device) =>
        AUTH_STATUSES.filter(
          (status) => signInOf(world, device) !== status
        ).map((status) => [device, status])
      ),
      evidence: devices.includes(id) && signInOf(world, id) === value,
    },
  };
}

export function watchDeviceFaults(
  world: SyncWorld,
  step: ScenarioStep,
  initial: boolean
) {
  const id = typeof step.args[0] === 'string' ? step.args[0] : '';
  const original = world.clients.get(id)?.dbBundle.raw;
  const previousDamage = world.runtime.kernel.faults.lastDamage;
  return directFaults<SyncWorld>((state) => {
    const {
      clients,
      runtime: { kernel },
    } = state;
    const devices = clientIds(state);
    const database = clients.get(id)?.dbBundle.raw;
    const damage = kernel.faults.lastDamage;
    const available = (fits: (world: SyncWorld, device: string) => boolean) =>
      devices.filter((device) => fits(state, device)).map((device) => [device]);
    return {
      offline: { choices: available(isOnline), evidence: isOnline(state, id) },
      disconnect: {
        choices: available(isConnected),
        evidence: isConnected(state, id),
      },
      crash: {
        choices: devices.map((device) => [device]),
        evidence: clients.has(id),
      },
      restart: {
        choices: devices.map((device) => [device]),
        evidence:
          database !== undefined &&
          original !== undefined &&
          database !== original,
      },
      serverCrash: processFault(state, theServer),
      brokerCrash: processFault(state, thePushService),
      partition: {
        choices: devices
          .filter((device) => !isCut(state, device))
          .map((device) => [device, 'sync']),
        evidence: clients.has(id) && isCut(state, id),
      },
      ...settings(state, step, devices),
      tamperLocalStorage: {
        choices: storageChoices(state, devices),
        evidence:
          damage !== previousDamage &&
          damage?.device === id &&
          damage.tamper === step.args[1],
      },
    };
  })(world, step, initial);
}
