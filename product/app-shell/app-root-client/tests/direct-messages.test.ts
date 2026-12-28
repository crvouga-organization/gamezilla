import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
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
