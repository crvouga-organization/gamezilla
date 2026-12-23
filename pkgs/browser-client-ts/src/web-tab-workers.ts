// @io-wall-ok coordination
export function hasSharedWorkers(): boolean {
  return typeof SharedWorker !== 'undefined';
}

export function hasWorkers(): boolean {
  return typeof Worker !== 'undefined';
}

export function joinSharedWorker(url: string, name: string): SharedWorker {
  return new SharedWorker(url, { name, type: 'module' });
}

export function startWorker(url: string, name: string): Worker {
  return new Worker(url, { name, type: 'module' });
}
