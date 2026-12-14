#!/usr/bin/env bun
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { registerDevSimulator } from '@pkgs/dev-owner-server-ts/dev-owner-resources';
// @io-wall-ok process platform filesystem
import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, SetupError } from '@pkgs/os-server-ts/tool-form';
import { SIM_SPEC } from './sim-spec';
import { readDeviceList } from './simctl';

export async function openDevices(ids: string[]) {
  const specs = SIM_SPEC.filter((spec) => ids.includes(spec.id));
  if (!specs.length || specs.length !== ids.length)
    throw new SetupError('Select one or more listed simulators.');
  if (process.platform !== 'darwin')
    throw new SetupError('Start this command on a Mac with Xcode installed.');
  const raw = await command(
    ['xcrun', 'simctl', 'list', 'devices', 'available', '--json'],
    { failure: 'Install Xcode and select its developer directory.' }
  );
  const devices = readDeviceList(JSON.parse(raw));
  const selected = specs.map((spec) => {
    const device = Object.values(devices)
      .flat()
      .find((row) => row.name === spec.name);
    if (!device || !/^[a-f0-9-]{36}$/i.test(device.udid))
      throw new SetupError(
        'Create ' + spec.name + ' in Xcode Devices and Simulators first.'
      );
    return device;
  });
  for (const device of selected) {
    if (device.state === 'Booted') continue;
    registerDevSimulator(
      realpathSync(join(import.meta.dirname, '../../..')),
      device.udid
    );
    await command(['xcrun', 'simctl', 'boot', device.udid], {
      failure:
        'Could not boot ' + device.name + '. Check the installed iOS runtime.',
    });
  }
  await command(['open', '-a', 'Simulator'], {
    failure: 'Check the Mac has a desktop session with Simulator installed.',
  });
  return selected.map((row) => row.name).join(', ');
}

export function simulatorsTool() {
  return {
    agent: {
      inputs: { device: 'strings' },
      required: ['device'],
      notes: SIM_SPEC.map((s) => s.id).join(', '),
      writes: 'Open iOS simulators on this Mac.',
    } as const,
    title: 'Open iOS simulators',
    view: () =>
      '<p>Open on the Mac running this command.</p>' +
      SIM_SPEC.map(
        (s) =>
          '<label><input type="checkbox" name="device" value="' +
          s.id +
          '">' +
          escape(s.name) +
          '</label>'
      ).join('') +
      '<button>Open selected simulators</button>',
    async submit(data: FormData) {
      const opened = await openDevices(data.getAll('device').map(String));
      return {
        done: true,
        data: { opened },
        html: '<p>Opened ' + escape(opened) + '</p>',
      };
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  await openDevices(args);
}
