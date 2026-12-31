// @io-wall-ok environment process

import type { HostCapabilities } from './assembly';
import { spawner } from './commands';
import { send } from './http-send';
import { systemClock } from './system-clock';
import { stateFile } from './wall-node-fs';

const { env } = process;

export function printLine(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function warn(message: string): void {
  process.stderr.write(`${message}\n`);
}

type Environment = Readonly<Record<string, string | undefined>>;

function host(
  environment: (name: string) => Environment,
  timeout: number
): HostCapabilities {
  return {
    env,
    spawn: spawner(environment, timeout),
    send: (url, init) => send(url, init),
    clock: systemClock,
    state: stateFile,
  };
}

export function processHost(timeout = 60_000): HostCapabilities {
  return host(() => env, timeout);
}

export function isolatedHost(timeout: number): HostCapabilities {
  const token = env['GH_TOKEN'];
  return host(
    (name) => ({
      PATH: env['PATH'],
      HOME: env['HOME'],
      ...(name === 'gh' && token ? { GH_TOKEN: token } : {}),
    }),
    timeout
  );
}
