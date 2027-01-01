import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { LiveRequest, PubSubMux } from '@platform/pubsub-shared/interface';
import { createDirectMessages } from '@product/app-module-shared/direct-messages';

test('a message that is not a sync push also reaches direct listeners; a push does not', async () => {
  const live = createInMemoryPubSub({ logger: createNoopLogger() });
  const direct = createDirectMessages();
  const engineHeard: unknown[] = [];
  const appHeard: unknown[] = [];
  const stop = direct.subscribe('user:bob', (data) => appHeard.push(data));
  direct
    .heardFrom(live)
    ?.subscribe('user:bob', (data) => engineHeard.push(data));

  await live.publish('user:bob', { pushSeq: '1', tables: ['games'] });
  await live.publish('user:bob', { type: 'hello' });
  expect(engineHeard).toHaveLength(2);
  expect(appHeard).toEqual([{ type: 'hello' }]);

  stop();
  await live.publish('user:bob', { type: 'hello' });
  expect(appHeard).toHaveLength(1);
  expect(direct.heardFrom(null)).toBeNull();
});

test('a listener keeps hearing messages after the connection is replaced', async () => {
  const direct = createDirectMessages();
  const heard: unknown[] = [];
  direct.subscribe('user:bob', (data) => heard.push(data));
  for (const type of ['first', 'second']) {
    const live = createInMemoryPubSub({ logger: createNoopLogger() });
    direct.heardFrom(live)?.subscribe('user:bob', () => undefined);
    await live.publish('user:bob', { type });
    live.close();
  }
  expect(heard).toEqual([{ type: 'first' }, { type: 'second' }]);
});

test('direct requests follow the current link without replacing mux notifications', async () => {
  const direct = createDirectMessages();
  const notified: PubSubMux[] = [];
  direct.onMux = (mux) => notified.push(mux);
  const mux: PubSubMux = {
    isEnabled: () => true,
    syncRequest: async () => ({ kind: 'http', reason: 'busy' }),
    sendObs: () => true,
    rebindAuth: () => false,
    onObsFull: () => () => undefined,
    onAuthRevoked: () => () => undefined,
  };
  const port: LiveRequest = {
    supports: (name) => name === 'echo',
    send: async (_name, payload) => ({
      kind: 'ok',
      status: 200,
      results: payload,
    }),
  };
  const live = Object.assign(
    createInMemoryPubSub({ logger: createNoopLogger() }),
    { mux, liveRequest: port }
  );
  expect(direct.liveRequest).toBeUndefined();
  const first = direct.heardFrom(live);
  expect(notified).toEqual([mux]);
  expect(direct.mux).toBe(mux);
  expect(direct.liveRequest).toBe(port);
  expect(first?.liveRequest).toBe(port);
  expect(await direct.liveRequest?.send('echo', { value: 1 })).toEqual({
    kind: 'ok',
    status: 200,
    results: { value: 1 },
  });
  const second = direct.heardFrom(
    createInMemoryPubSub({ logger: createNoopLogger() })
  );
  expect(direct.liveRequest).toBeUndefined();
  expect(first?.liveRequest).toBeUndefined();
  direct.heardFrom(null);
  expect(direct.liveRequest).toBeUndefined();
  first?.close();
  second?.close();
});
