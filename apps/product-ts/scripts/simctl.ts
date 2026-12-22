// @io-wall-ok filesystem process

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireArray, requireRecord, requireString } from './json-shape';
import { reconcileAction } from './reconcile-sim';
import type { SimSpecEntry } from './sim-spec';

export type SimDeviceRecord = {
  readonly udid: string;
  readonly name: string;
  readonly state: string;
  readonly deviceTypeIdentifier: string;
  readonly runtimeIdentifier: string;
};

type SimDeviceJson = {
  udid: string;
  name: string;
  state: string;
  deviceTypeIdentifier: string;
};

function log(message: string): void {
  process.stderr.write(`[sims:setup] ${message}\n`);
}

function captureJson<T>(
  cmd: string,
  args: string[],
  read: (json: unknown) => T
): T {
  const raw = execFileSync(cmd, args, { encoding: 'utf8' });
  return read(JSON.parse(raw));
}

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

export function listDevices(): SimDeviceRecord[] {
  const devices = captureJson(
    'xcrun',
    ['simctl', 'list', 'devices', 'available', '--json'],
    readDeviceList
  );
  const rows: SimDeviceRecord[] = [];
  for (const [runtimeIdentifier, list] of Object.entries(devices)) {
    for (const device of list) {
      rows.push({
        udid: device.udid,
        name: device.name,
        state: device.state,
        deviceTypeIdentifier: device.deviceTypeIdentifier,
        runtimeIdentifier,
      });
    }
  }
  return rows;
}

export function findDeviceByName(name: string): SimDeviceRecord | undefined {
  return listDevices().find((device) => device.name === name);
}

function coreSimulatorDataDir(udid: string): string {
  return join(
    homedir(),
    'Library',
    'Developer',
    'CoreSimulator',
    'Devices',
    udid,
    'data'
  );
}

export function isSimDataPresent(udid: string): boolean {
  return existsSync(coreSimulatorDataDir(udid));
}

function createDevice(
  name: string,
  deviceType: string,
  runtime: string
): string {
  return execFileSync(
    'xcrun',
    ['simctl', 'create', name, deviceType, runtime],
    { encoding: 'utf8' }
  ).trim();
}

function shutdownDevice(udid: string): void {
  try {
    execFileSync('xcrun', ['simctl', 'shutdown', udid], { stdio: 'pipe' });
  } catch (error) {
    log(`could not shut down ${udid}: ${errorMessage(error)}`);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function deleteDevice(udid: string): void {
  execFileSync('xcrun', ['simctl', 'delete', udid], { stdio: 'inherit' });
}

export function reconcileSim(entry: SimSpecEntry): SimDeviceRecord {
  const existing = findDeviceByName(entry.name);
  const dataPresent =
    existing === undefined ? true : isSimDataPresent(existing.udid);
  const action = reconcileAction(entry, existing, { dataPresent });

  if (action === 'reuse' && existing !== undefined) {
    log(`Reusing "${entry.name}" (${existing.udid}, state=${existing.state}).`);
    return existing;
  }

  if (action === 'recreate' && existing !== undefined) {
    if (!dataPresent) {
      log(
        `Recreating "${entry.name}" — device data missing on disk (${existing.udid}).`
      );
    } else {
      log(
        `Recreating "${entry.name}" — type/runtime changed (${existing.deviceTypeIdentifier} / ${existing.runtimeIdentifier}).`
      );
    }
    if (existing.state === 'Booted') {
      shutdownDevice(existing.udid);
    }
    deleteDevice(existing.udid);
  }

  log(`Creating "${entry.name}" (${entry.deviceType} on ${entry.runtime})…`);
  const udid = createDevice(entry.name, entry.deviceType, entry.runtime);
  log(`Created "${entry.name}" (${udid}).`);
  return {
    udid,
    name: entry.name,
    state: 'Shutdown',
    deviceTypeIdentifier: entry.deviceType,
    runtimeIdentifier: entry.runtime,
  };
}
