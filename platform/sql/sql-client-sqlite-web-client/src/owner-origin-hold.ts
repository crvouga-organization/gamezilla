import type { RpcRequest } from '@platform/sql-client-sqlite-web-shared/rpc';

export type OriginHold = {
  hold(origin: string): void;
  wait(request: RpcRequest): Promise<void>;
  release(origin: string | undefined): void;
  releaseAll(): void;
};

const TX_OPS = new Set([
  'txQuery',
  'txRun',
  'txRunBatch',
  'txProgram',
  'commitTx',
  'rollbackTx',
]);

function requestOrigin(request: RpcRequest): string | undefined {
  return request.origin ?? request.from;
}

function isForegroundBegin(request: RpcRequest): boolean {
  if (request.op !== 'beginTx') return false;
  const payload = request.payload;
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'priority' in payload &&
    payload.priority === 'foreground'
  );
}

function mayPassHeldOrigin(request: RpcRequest): boolean {
  return (
    isForegroundBegin(request) ||
    request.op === 'beginTx' ||
    TX_OPS.has(request.op)
  );
}

export function createOriginHold(): OriginHold {
  let heldOrigin: string | null = null;
  const waiters = new Set<PromiseWithResolvers<void>>();
  const clear = (): void => {
    heldOrigin = null;
    const pending = [...waiters];
    waiters.clear();
    for (const waiter of pending) waiter.resolve();
  };
  return {
    hold(origin) {
      heldOrigin = origin;
    },
    wait(request) {
      if (heldOrigin === null) return Promise.resolve();
      if (requestOrigin(request) !== heldOrigin) return Promise.resolve();
      if (mayPassHeldOrigin(request)) return Promise.resolve();
      const waiter = Promise.withResolvers<void>();
      waiters.add(waiter);
      waiter.promise.then(
        () => waiters.delete(waiter),
        () => waiters.delete(waiter)
      );
      return waiter.promise;
    },
    release(origin) {
      if (origin === undefined || origin !== heldOrigin) return;
      clear();
    },
    releaseAll: clear,
  };
}
