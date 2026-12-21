import { expect, test } from 'bun:test';
import { createSubscribeQueries } from '../src/subscribe-queries';

const scope = { name: 'table', params: {} };

test('leaving an offline screen settles its wait and releases only its own reference', async () => {
  const first = Promise.withResolvers<undefined>();
  let refs = 0;
  const subscribe = createSubscribeQueries(() => {
    refs++;
    return {
      waitForFirstSync: () => first.promise,
      unsubscribe: () => {
        refs--;
      },
    };
  });
  const room = subscribe([scope]);
  const menu = subscribe([scope]);
  const result = menu.ready;
  menu.unsubscribe();
  menu.unsubscribe();
  expect(refs).toBe(1);
  expect(await result).toBe(false);
  first.resolve(undefined);
  expect(await room.ready).toBe(true);
  expect(await menu.ready).toBe(false);
  room.unsubscribe();
  expect(refs).toBe(0);
});

test('empty groups are ready and a failed sync is reported to the mounted screen', async () => {
  const subscribe = createSubscribeQueries(() => ({
    waitForFirstSync: () => Promise.reject(new Error('sync failed')),
    unsubscribe: () => {},
  }));
  expect(await subscribe([]).ready).toBe(true);
  const group = subscribe([scope]);
  await expect(group.ready).rejects.toThrow('sync failed');
  group.unsubscribe();
});

test('a group waits for every query and ignores repeated cleanup after success', async () => {
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const released: string[] = [];
  const subscribe = createSubscribeQueries((name) => ({
    waitForFirstSync: () => (name === 'table' ? first.promise : second.promise),
    unsubscribe: () => released.push(name),
  }));
  const group = subscribe([scope, { name: 'players', params: {} }]);
  first.resolve(undefined);
  expect(await Promise.race([group.ready, Promise.resolve('pending')])).toBe(
    'pending'
  );
  second.resolve(undefined);
  expect(await group.ready).toBe(true);
  group.unsubscribe();
  group.unsubscribe();
  expect(await group.ready).toBe(true);
  expect(released).toEqual(['table', 'players']);
});
