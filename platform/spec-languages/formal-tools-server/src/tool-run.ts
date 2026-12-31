// @io-wall-ok process environment

import { spawnSync } from 'node:child_process';
import { delimiter, join } from 'node:path';

export const RUN_TIMEOUT_MS = 300_000;

export type Captured = {
  readonly status: number | null;
  readonly output: string;
};

export function runTool(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly timeoutMs?: number;
  }
): Captured {
  const result = spawnSync(command, [...args], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: options.timeoutMs ?? RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 64 * 1024 * 1024,
  });
  const failure = result.error === undefined ? '' : String(result.error);
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}${failure}`,
  };
}

const toolHomes = new Map<string, string | null>();

export function toolHome(
  formalDir: string,
  tool: string,
  override: string
): string | null {
  const pinned = process.env[override];
  if (pinned !== undefined && pinned.length > 0) return pinned;
  return miseWhere(formalDir, tool);
}

export function miseWhere(formalDir: string, tool: string): string | null {
  const key = JSON.stringify([formalDir, tool]);
  const known = toolHomes.get(key);
  if (known !== undefined) return known;
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = spawnSync('mise', ['where', tool], {
      cwd: formalDir,
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const home = result.stdout?.trim();
    if (result.status === 0 && home) {
      toolHomes.set(key, home);
      return home;
    }
  }
  toolHomes.set(key, null);
  return null;
}

export function leanEnv(formalDir: string): NodeJS.ProcessEnv {
  const home = toolHome(formalDir, 'http:lean', 'LEAN_HOME');
  const path = process.env['PATH'] ?? '';
  return home === null
    ? process.env
    : { ...process.env, PATH: `${join(home, 'bin')}${delimiter}${path}` };
}
