import { present } from '@pkgs/assert-root-shared-ts/present';
import { MatchmakingDevice } from '@pkgs/matchmaking-root-shared-ts/device';
import type { MatchmakingWorld } from './matchmaking-world';

export type PersonDevice = {
  readonly person: string;
  readonly place?: string;
};

function deviceKey({ person, place = 'phone' }: PersonDevice): string {
  return JSON.stringify([person, place]);
}

export function deviceAt(
  s: MatchmakingWorld,
  device: PersonDevice
): MatchmakingDevice {
  const key = deviceKey(device);
  const existing = s.devices.get(key);
  if (existing !== undefined) return existing;
  const client = new MatchmakingDevice(device.person, {
    matchmaking: () => s.deviceServer,
  });
  s.devices.set(key, client);
  return client;
}

export async function refreshDevices(s: MatchmakingWorld): Promise<void> {
  await Promise.all([...s.devices.values()].map((device) => device.refresh()));
}

export function deviceView(s: MatchmakingWorld, device: PersonDevice) {
  return s.devices.get(deviceKey(device))?.view() ?? null;
}

export function deviceRange(s: MatchmakingWorld, device: PersonDevice): number {
  return present(
    s.devices.get(deviceKey(device)),
    'a device showing a range'
  ).range();
}

export function deviceConnected(
  s: MatchmakingWorld,
  device: PersonDevice
): boolean {
  return s.devices.get(deviceKey(device))?.connected() ?? true;
}
