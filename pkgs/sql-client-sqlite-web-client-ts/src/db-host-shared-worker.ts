// @io-wall-ok clock
/// <reference lib="webworker" />

import { createLogger } from '@pkgs/logger-shared-ts/logger';
import type { BrokerPort } from '@pkgs/sql-client-sqlite-web-shared-ts/broker-core';
import { createBrokerCore } from '@pkgs/sql-client-sqlite-web-shared-ts/broker-core';
import { createRpcIdFactory } from '@pkgs/sql-client-sqlite-web-shared-ts/rpc';

declare const self: SharedWorkerGlobalScope;

const log = createLogger({
  name: 'db-host-shared-worker',
  now: () => Date.now(),
});

const nextPortId = createRpcIdFactory('port');

function locksOf(
  nav: { readonly locks?: LockManager | undefined } | undefined
): LockManager | undefined {
  return nav?.locks;
}

const broker = createBrokerCore(
  {
    setTimeout: (fn, ms) => self.setTimeout(fn, ms),
    clearTimeout: (id) => {
      if (typeof id === 'number') self.clearTimeout(id);
    },
    now: () => Date.now(),
  },
  (lock, gone) => {
    const locks = locksOf(self.navigator);
    if (locks === undefined) return false;
    void locks.request(lock, () => gone());
    return true;
  }
);

self.setInterval(() => {
  broker.tickHeartbeatReaper();
}, 5_000);

self.addEventListener('error', (event) => {
  const message =
    event.error instanceof Error
      ? event.error.message
      : event.message || 'shared worker error';
  log.error('db-host-shared-worker uncaught error', { error: message });
});

self.addEventListener('unhandledrejection', (event) => {
  const message =
    event.reason instanceof Error ? event.reason.message : String(event.reason);
  log.error('db-host-shared-worker unhandled rejection', { error: message });
});

self.onconnect = (event: MessageEvent) => {
  const port = event.ports[0];
  if (port === undefined) return;
  const id = nextPortId();
  const brokerPort: BrokerPort = {
    id,
    postMessage: (message) => {
      port.postMessage(message);
    },
    close: () => {
      port.close();
    },
  };
  broker.attachPort(brokerPort);
  port.start();
  port.onmessage = (msgEvent: MessageEvent) => {
    broker.handleMessage(id, msgEvent.data);
  };
  port.onmessageerror = () => {
    broker.detachPort(id);
  };
  port.addEventListener('close', () => {
    broker.detachPort(id);
  });
};
