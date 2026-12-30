// @io-wall-ok process
import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import {
  type ChildProcessContext,
  childProcessOptions,
} from './process-lifecycle';

export interface StreamingProcess {
  readonly stdout: Readable;
  readonly stderr: Readable;
  readonly completed: Promise<number | null>;
  stop(): void;
  terminate(): void;
}

export interface ProcessRequest extends ChildProcessContext {
  readonly command: string;
  readonly args: readonly string[];
  readonly signal?: AbortSignal;
}

export function startProcess(request: ProcessRequest): StreamingProcess {
  request.signal?.throwIfAborted();
  const child = spawn(request.command, [...request.args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    ...childProcessOptions(request),
  });
  const stop = () => {
    child.kill('SIGKILL');
  };
  request.signal?.addEventListener('abort', stop, { once: true });
  const completed = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      request.signal?.removeEventListener('abort', stop);
      resolve(code);
    });
  });
  void completed.catch(() => undefined);
  return {
    stdout: child.stdout,
    stderr: child.stderr,
    completed,
    stop,
    terminate: () => {
      child.kill('SIGTERM');
    },
  };
}
