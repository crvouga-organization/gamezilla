// @io-wall-ok coordination
import { maybeMissing } from './maybe-missing';

export function hasSharedWorkers(): boolean {
  return maybeMissing(globalThis.SharedWorker) !== undefined;
}

export function hasWorkers(): boolean {
  return maybeMissing(globalThis.Worker) !== undefined;
}

export function joinSharedWorker(url: string, name: string): SharedWorker {
  return new SharedWorker(url, { name, type: 'module' });
}

export function startWorker(url: string, name: string): Worker {
  return new Worker(url, { name, type: 'module' });
}
