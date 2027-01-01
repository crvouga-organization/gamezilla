import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSubMux } from '@platform/pubsub-shared/interface';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import { createOfflineClientEnv } from '@product/app-root-client/offline-client-env';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { authClientPortDouble } from './auth-client-port-double';
import { clientEnvDouble, clientPubSubArgs } from './client-env-double';
import { silentOfflineLogger } from './offline-test-logger';

function networkEnv(overrides: Partial<ClientEnv> = {}): ClientEnv {
  return clientEnvDouble({
    events: createInMemoryPubSub({ logger: createNoopLogger() }),
    createPubSub: () => createInMemoryPubSub({ logger: createNoopLogger() }),
    ...overrides,
  });
}

// regression: offline-production-push-factory
test('the offline composition preserves the injected live-update factory and connection arguments', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  offline.setOffline(true);
  const urls: string[] = [];
  const source = networkEnv({
    createPubSub: (args) => {
      urls.push(args.url);
      return createInMemoryPubSub({ logger: createNoopLogger() });
    },
  });
  const client = createOfflineClientEnv(source, offline);
  const push = client.env.createPubSub(
    clientPubSubArgs('wss://app.example.test/api/pubsub')
  );
  const detach = push?.subscribe('account:alice', () => undefined);
  expect(urls).toEqual([]);

  offline.setOffline(false);
  expect(urls).toEqual(['wss://app.example.test/api/pubsub']);
  offline.setOffline(true);
  expect(push?.status()).toBe('down');
  offline.setOffline(false);
  expect(urls).toEqual([
    'wss://app.example.test/api/pubsub',
    'wss://app.example.test/api/pubsub',
  ]);
  detach?.();
  push?.close();
});

// regression: offline-auth-inflight-http
test('auth receives gated HTTP so going offline aborts requests already underway', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  let signal: AbortSignal | undefined;
  let requests = 0;
  const source = networkEnv({
    server: async (_input, init) => {
      requests += 1;
      signal = init?.signal ?? undefined;
      return await new Promise<Response>(() => undefined);
    },
    createAuthClient: (http) =>
      authClientPortDouble({
        session: {
          getSnapshot: () => ({ session: null, isHydrated: true, error: null }),
          subscribe: () => () => undefined,
          refresh: async () => {
            await http('https://example.test/auth/session');
          },
        },
      }),
  });
  const client = createOfflineClientEnv(source, offline);
  const auth = client.env.createAuthClient(client.env.server);
  const firstRefresh = auth.session.refresh().catch((error: unknown) => error);
  await Promise.resolve();

  offline.setOffline(true);

  expect(signal?.aborted).toBe(true);
  expect(await firstRefresh).toBeInstanceOf(Error);
  await expect(auth.session.refresh()).rejects.toMatchObject({
    name: 'HttpNetworkError',
  });
  expect(requests).toBe(1);
});

// regression: population-observation-factory-arguments
test('observation subscriptions preserve injected credentials and the offline live-update factory', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  offline.setOffline(true);
  const calls: ClientPubSubArgs[] = [];
  const source = networkEnv({
    createPubSub: (args) => {
      calls.push(args);
      return createInMemoryPubSub({ logger: createNoopLogger() });
    },
  });
  const args: ClientPubSubArgs = {
    url: 'wss://app.example.test/api/pubsub',
    credentials: async () => ({ token: 'test-credential', anonId: 'device' }),
    timers: source.timers,
    random: source.random,
    logger: createNoopLogger(),
  };
  const push = createOfflineClientEnv(source, offline).env.createPubSub(args);
  const detach = push?.subscribe('user:account', () => undefined);
  expect(calls).toEqual([]);
  offline.setOffline(false);
  expect(calls).toEqual([args]);
  offline.setOffline(true);
  expect(push?.status()).toBe('down');
  detach?.();
  push?.close();
});

// regression: offline-wrapper-hides-missing-broker
test('a missing live-update address stays unavailable until its address hydrates', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  const urls: string[] = [];
  let closed = 0;
  const source = networkEnv({
    createPubSub: (args) => {
      urls.push(args.url);
      if (args.url.length === 0) return null;
      const port = createInMemoryPubSub({ logger: createNoopLogger() });
      const close = port.close.bind(port);
      port.close = () => {
        closed += 1;
        close();
      };
      return port;
    },
  });
  const env = createOfflineClientEnv(source, offline).env;
  expect(env.createPubSub(clientPubSubArgs(''))).toBeNull();
  const push = env.createPubSub(clientPubSubArgs('ws://app.test/api/pubsub'));
  expect(push).not.toBeNull();
  present(push, 'push').subscribe('user:alice', () => undefined);
  expect(urls).toEqual(['', 'ws://app.test/api/pubsub']);
  offline.setOffline(true);
  expect(closed).toBe(1);
  offline.setOffline(false);
  expect(urls).toEqual([
    '',
    'ws://app.test/api/pubsub',
    'ws://app.test/api/pubsub',
  ]);
  present(push, 'push').close();
  expect(closed).toBe(2);
});

test('the app exposes only the current session socket through the offline wrapper', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  let opens = 0;
  const socket = (): PubSubMux => ({
    isEnabled: () => true,
    syncRequest: async () => {
      throw new Error('unused');
    },
    sendObs: () => true,
    rebindAuth: () => true,
    onObsFull: () => () => {},
    onAuthRevoked: () => () => {},
  });
  const first = socket();
  const second = socket();
  let loaded = false;
  const source = networkEnv({
    createPubSub: () => {
      const mux = ++opens === 1 ? first : second;
      const live = createInMemoryPubSub({ logger: createNoopLogger() });
      return Object.defineProperty(live, 'mux', {
        get: () => (loaded ? mux : undefined),
      });
    },
  });
  const { env } = createOfflineClientEnv(source, offline);
  const push = env.directMessages.heardFrom(
    env.createPubSub(clientPubSubArgs('wss://app.example.test/api/pubsub'))
  );
  expect(env.directMessages.mux).toBeUndefined();
  loaded = true;
  expect(env.directMessages.mux).toBe(first);
  offline.setOffline(true);
  expect(env.directMessages.mux).toBeUndefined();
  expect(opens).toBe(1);
  offline.setOffline(false);
  expect(env.directMessages.mux).toBe(second);
  push?.close();
  expect(env.directMessages.mux).toBeUndefined();
  expect(opens).toBe(2);
});
