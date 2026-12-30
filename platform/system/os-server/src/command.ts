// @io-wall-ok process environment
import { spawnSync } from 'node:child_process';

export interface RunOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

export interface CaptureResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number | null;
}

export function findExecutable(name: string): string | null {
  return Bun.which(name);
}

export function run(
  cmd: string,
  args: readonly string[],
  opts: RunOptions = {}
): void {
  const r = spawnSync(cmd, [...args], {
    stdio: 'inherit',
    env: opts.env ?? process.env,
    ...(opts.timeoutMs === undefined
      ? {}
      : { timeout: opts.timeoutMs, killSignal: 'SIGKILL' }),
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
  });
  if (r.status !== 0 || r.error) {
    throw new Error(
      `${cmd} ${args.join(' ')} exited ${r.status ?? 'with error'}`
    );
  }
}

const CAPTURE_MAX_BYTES = 256 * 1024 * 1024;

export function capture(
  cmd: string,
  args: readonly string[],
  opts: RunOptions = {}
): CaptureResult {
  try {
    const r = spawnSync(cmd, [...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: CAPTURE_MAX_BYTES,
      env: opts.env ?? process.env,
      ...(opts.timeoutMs === undefined
        ? {}
        : { timeout: opts.timeoutMs, killSignal: 'SIGKILL' }),
      ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    });
    return {
      stdout: (r.stdout ?? '').toString(),
      stderr: (r.stderr ?? '').toString(),
      status: r.status,
    };
  } catch (e) {
    return {
      stdout: '',
      stderr: e instanceof Error ? e.message : String(e),
      status: null,
    };
  }
}
