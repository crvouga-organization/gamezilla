// @io-wall-ok environment process
import { spawner } from '../adapters/host/commands';
import { stateFile } from '../adapters/host/state-file';
import { send, systemClock } from '../adapters/host/system';
import type { HostCapabilities } from '../composition/wiring';

const { env } = process;

export function printLine(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function warn(message: string): void {
  process.stderr.write(`${message}\n`);
}

export function processHost(
  isolated: boolean,
  timeout = 60_000
): HostCapabilities {
  const token = env['GH_TOKEN'];
  const minimal = (name: string) => ({
    PATH: env['PATH'],
    HOME: env['HOME'],
    ...(name === 'gh' && token ? { GH_TOKEN: token } : {}),
  });
  return {
    env,
    spawn: spawner(isolated ? minimal : () => env, timeout),
    send: (url, init) => send(url, init),
    clock: systemClock,
    state: stateFile,
  };
}
