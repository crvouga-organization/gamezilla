import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import { createDirectMessages } from '@product/app-module-shared/direct-messages';
import { createInMemoryClientPorts } from '@product/app-root-client/in-memory-client-ports';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { authClientPortDouble } from './auth-client-port-double';

export function clientEnvDouble(overrides: Partial<ClientEnv> = {}): ClientEnv {
  const harness = createHarnessClock();
  let ids = 0;
  return {
    ...createInMemoryClientPorts({
      clock: harness.clock,
      timers: harness.timers,
    }),
    clock: harness.clock,
    timers: harness.timers,
    createId: () => `id-${++ids}`,
    random: () => 0.5,
    seed: 1n,
    server: async () => new Response('ok'),
    events: createInMemoryPubSub({ logger: createNoopLogger() }),
    directMessages: createDirectMessages(),
    createPubSub: () => null,
    openSqlClient: () => Promise.reject(new Error('no local database here')),
    kv: new KvImplInMemory(),
    secureStorage: createSecureStorageStore(createInMemorySecureStorage()),
    room: () => {
      throw new Error('no live room in this test');
    },
    serverUrl: 'http://localhost',
    createAuthClient: () => authClientPortDouble(),
    openExternalUrl: () => Promise.resolve(),
    resolveDatabaseName: ({ userId }) => `user_${userId}`,
    moderation: shippedModerationRules(),
    ...overrides,
  };
}

export function clientPubSubArgs(url: string): ClientPubSubArgs {
  const harness = createHarnessClock();
  return {
    url,
    credentials: async () => ({ token: 'test-credential', anonId: 'device' }),
    timers: harness.timers,
    random: () => 0.5,
    logger: createNoopLogger(),
  };
}
