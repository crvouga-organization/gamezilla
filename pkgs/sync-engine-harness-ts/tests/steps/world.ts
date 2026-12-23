import { scriptLifecycle } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';
import { syncCommands } from '@pkgs/sync-engine-harness-ts/device-actions';
import type { goesBack } from '@pkgs/sync-engine-harness-ts/reads';
import type { SyncWorld as SyncSurface } from '@pkgs/sync-engine-harness-ts/sync-writes';
import { SYNC_TARGET, syncSetup } from '@pkgs/sync-engine-harness-ts/system';

export type Device = { readonly actor: string; readonly kind: string };

export type SyncWorld = {
  readonly s: SystemScript<SyncSurface>;
  readonly devices: Set<string>;
  readonly spaceOf: Map<string, string>;
  readonly hostOf: Map<string, string>;
  readonly arrivalsMs: Map<string, number[]>;
  readonly offline: OfflineDevices;
  noteWatch: ReturnType<typeof goesBack> | null;
};

export class OfflineDevices {
  private readonly ids = new Set<string>();
  has(device: Device): boolean {
    return this.ids.has(clientId(device));
  }
  set(device: Device, isOffline: boolean): void {
    if (isOffline) this.ids.add(clientId(device));
    else this.ids.delete(clientId(device));
  }
}

export const { Given, When, Then } = stepsFor<SyncWorld>();

export function clientId(device: Device): string {
  return device.kind === 'app'
    ? device.actor
    : `${device.actor}-${device.kind}`;
}

export const app = (actor: string): Device => ({ actor, kind: 'app' });

export async function ensureDevice(
  w: SyncWorld,
  device: Device,
  scopedToSpaces = false
): Promise<string> {
  const id = clientId(device);
  if (!w.devices.has(id)) {
    w.devices.add(id);
    await w.s.apply(syncCommands.addClient, {
      id,
      actorId: device.actor,
      inSpaces: scopedToSpaces,
    });
  }
  return id;
}

export async function createSyncWorld(
  target = SYNC_TARGET
): Promise<SyncWorld> {
  return {
    s: await target.open(syncSetup()),
    devices: new Set(),
    spaceOf: new Map(),
    hostOf: new Map(),
    arrivalsMs: new Map(),
    offline: new OfflineDevices(),
    noteWatch: null,
  };
}

export function syncLifecycle(target: typeof SYNC_TARGET) {
  return scriptLifecycle(() => createSyncWorld(target));
}

export function useSyncWorld(): void {
  setWorld(syncLifecycle(SYNC_TARGET));
}
