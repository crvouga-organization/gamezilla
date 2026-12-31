// @io-wall-ok process timers
import { spawn } from 'node:child_process';

type Captured = { readonly code: number | null; readonly output: string };

export function spawnCapture(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly timeoutMs: number;
    readonly env?: NodeJS.ProcessEnv;
  }
): Promise<Captured> {
  const { cwd, timeoutMs, env } = options;
  return new Promise((resolve) => {
    const child = spawn(command, [...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += String(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      output += String(chunk);
    });
    const timer = globalThis.setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('close', (code) => {
      globalThis.clearTimeout(timer);
      resolve({ code, output });
    });
    child.on('error', (error) => {
      globalThis.clearTimeout(timer);
      resolve({ code: null, output: String(error) });
    });
  });
}
