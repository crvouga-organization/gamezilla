import { requireArray, requireRecord, requireString } from './json-shape';
import type { SimSpecEntry } from './sim-spec';

type SimDeviceJson = {
  udid: string;
  name: string;
  state: string;
  deviceTypeIdentifier: string;
};

function readSimDevice(value: unknown): SimDeviceJson {
  const row = requireRecord(value, 'a simulator device');
  return {
    udid: requireString(row['udid'], 'a simulator udid'),
    name: requireString(row['name'], 'a simulator name'),
    state: requireString(row['state'], 'a simulator state'),
    deviceTypeIdentifier: requireString(
      row['deviceTypeIdentifier'],
      'a simulator device type'
    ),
  };
}

export function readDeviceList(json: unknown): Record<string, SimDeviceJson[]> {
  const devices = requireRecord(
    requireRecord(json, 'simctl device list')['devices'],
    'simctl devices'
  );
  return Object.fromEntries(
    Object.entries(devices).map(([runtime, list]) => [
      runtime,
      requireArray(list, `devices of ${runtime}`).map(readSimDevice),
    ])
  );
}

const DEVICE_ID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function selectDevice(
  spec: SimSpecEntry,
  devices: Readonly<Record<string, readonly SimDeviceJson[]>>
): SimDeviceJson | undefined {
  const matches = devices[spec.runtime]?.filter(
    (row) =>
      row.name === spec.name && row.deviceTypeIdentifier === spec.deviceType
  );
  if (matches?.length !== 1) return undefined;
  const device = matches[0];
  return device && DEVICE_ID.test(device.udid) ? device : undefined;
}
