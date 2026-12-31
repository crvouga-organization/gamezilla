// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import type { Spawn } from '@platform/factory-shared/host-ports';

export type Environment = Readonly<Record<string, string | undefined>>;

const BUFFER = 32 * 1024 * 1024;

export function spawner(
  environment: (name: string) => Environment,
  timeout: number
): Spawn {
  return (name, args, input) => {
    const result = spawnSync(name, [...args], {
      encoding: 'utf8',
      input,
      timeout,
      maxBuffer: BUFFER,
      env: { ...environment(name) },
    });
    return {
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr || String(result.error ?? ''),
    };
  };
}
