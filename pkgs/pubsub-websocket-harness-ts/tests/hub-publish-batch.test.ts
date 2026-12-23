import { expect, test } from 'bun:test';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';
import { createHubHost } from '@pkgs/pubsub-websocket-server-ts/hub-host';
import {
  createHubPublisher,
  type HubNamespace,
} from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { encodeFrame } from '@pkgs/pubsub-websocket-shared-ts/wire';

function createMemoryHubState(): HubDurableObjectState {
  const emptyEntries: [string, unknown][] = [];
  const map = new Map(emptyEntries);
  return {
    storage: {
      get: (key) => Promise.resolve(map.get(key)),
      put: (entries) =>
        new Promise<void>((resolve) => {
          for (const [k, v] of Object.entries(entries)) map.set(k, v);

          resolve();
        }),
      delete: (keys) =>
        new Promise((resolve) => {
          let count = 0;
          for (const k of keys) {
            if (map.delete(k)) count += 1;
          }
          resolve(count);
        }),
      list: ({ prefix }) => {
        const out = new Map(emptyEntries);
        for (const [k, v] of map) {
          if (k.startsWith(prefix)) out.set(k, v);
        }
        return Promise.resolve(out);
      },
    },
    acceptWebSocket: () => undefined,
    getWebSockets: () => [],
  };
}

test('createHubPublisher batches multi-topic publishes into a single Durable Object fetch', async () => {
  const HubClass = createHubDurableObjectClass({
    createId: () => 'conn-1',
    logger: createLogger({ name: 'test-hub', now: () => 0 }),
  });
  const hub = new HubClass(createMemoryHubState());
  let fetchCount = 0;
  const namespace: HubNamespace = {
    idFromName: (name) => ({ name }),
    get: () => ({
      fetch: (request) =>
        new Promise((resolve) => {
          fetchCount += 1;
          resolve(hub.fetch(request));
        }),
    }),
  };
  const pubsub = createHubPublisher(namespace);
  expect(pubsub.publishBatch).toBeDefined();
  await pubsub.publishBatch?.([
    { topic: 'user:alice', data: { pushSeq: '1' } },
    { topic: 'user:bob', data: { pushSeq: '2' } },
    { topic: 'room:space-1', data: { pushSeq: '3' } },
    { topic: 'room:space-2', data: { pushSeq: '4' } },
  ]);
  expect(fetchCount).toBe(1);
});

test('the local hub host delivers a batched publish to every listening topic', async () => {
  let ids = 0;
  const host = createHubHost({
    createId: () => `conn-${String(++ids)}`,
    logger: createLogger({ name: 'test-local-hub', now: () => 0 }),
    upgradeHeader: 'x-test-upgrade',
  });
  const heard: string[] = [];
  const listener = host.service();
  await host.open(listener, {
    send: (raw) => heard.push(raw),
    close: () => undefined,
  });
  await host.message(
    listener,
    encodeFrame({ op: 'sub', topic: 'room:space-1' }),
    { send: (raw) => heard.push(raw), close: () => undefined }
  );
  const pubsub = createHubPublisher(host.namespace);
  await pubsub.publishBatch?.([
    { topic: 'user:alice', data: { pushSeq: '1' } },
    { topic: 'room:space-1', data: { pushSeq: '2' } },
  ]);
  expect(heard).toContain(
    encodeFrame({
      op: 'msg',
      topic: 'room:space-1',
      data: JSON.stringify({ pushSeq: '2' }),
    })
  );
});
