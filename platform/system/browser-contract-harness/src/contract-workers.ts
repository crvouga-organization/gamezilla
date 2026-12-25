import {
  joinSharedWorker,
  startWorker,
} from '@platform/browser-client/web-tab-workers';
import { hear } from './contract-notes';
import type { SharedWorkerSays } from './contract-shared-worker';
import type { FileStep } from './file-steps';

const joined = new Map<string, SharedWorker>();
const workers = new Map<string, Worker>();
const answers: ((outcomes: unknown) => void)[] = [];

function join(id: string, name: string, url: string): void {
  const worker = joinSharedWorker(url, name);
  joined.set(id, worker);
  worker.onerror = () => hear(`${id}: failed`);
  worker.port.onmessage = ({ data }: MessageEvent<SharedWorkerSays>) =>
    hear(`${id}: ${data}`);
  worker.port.start();
}

function start(id: string, url: string): void {
  const worker = startWorker(url, id);
  workers.set(id, worker);
  worker.onerror = (event) => {
    event.preventDefault();
    hear(`${id}: failed`);
  };
  worker.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (Array.isArray(data)) answers.shift()?.(data);
    else hear(`${id}: ${String(data)}`);
  };
}

function askFiles(id: string, steps: readonly FileStep[]): Promise<unknown> {
  return new Promise((resolve) => {
    answers.push(resolve);
    workers.get(id)?.postMessage({ steps });
  });
}

export const WORKER_STEPS = {
  join,
  tell: (id: string, data: string) => joined.get(id)?.port.postMessage(data),
  leavePort: (id: string) => joined.get(id)?.port.close(),
  start,
  terminate: (id: string) => workers.get(id)?.terminate(),
  files: askFiles,
} as const;
