import { expect, spyOn, test } from 'bun:test';
import { createInMemoryStorageArea } from '@platform/browser-shared/in-memory-storage-area';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';

const key = asKeyword('ui.prefs/game-chess-highlight');
const attr = asKeyword('ui.prefs/value');
const record = { [attr]: ['saved'] };

test('concurrent hydration reads once, returning independent snapshots', async () => {
  const area = createInMemoryStorageArea();
  const get = spyOn(area, 'get');
  const kv = new KvImplWeb('', area);
  await kv.put(key, record);
  const [a, b] = await Promise.all(
    Array.from({ length: 100 }, () => kv.get(key))
  );
  expect(get).toHaveBeenCalledTimes(1);
  expect(a).toEqual(record);
  expect(b).toEqual(a);
  expect(b?.[attr]).not.toBe(a?.[attr]);
  area.changeElsewhere(key, null);
  expect(await kv.get(key)).toBeNull();
  area.changeElsewhere(key, JSON.stringify(record));
  expect(await kv.get(key)).toEqual(record);
  area.refuse();
  await expect(kv.get(key)).rejects.toThrow();
});

test('a queued read never crosses a write, zap, transaction or namespace', async () => {
  const area = createInMemoryStorageArea();
  const kv = new KvImplWeb('one.', area);
  const other = new KvImplWeb('two.', area);
  const first = kv.get(key);
  const put = kv.put(key, record);
  const second = kv.get(key);
  const zap = kv.zap(key);
  const third = kv.get(key);
  const edit = kv.tx((tx) => tx.put(key, record));
  const last = kv.get(key);
  await Promise.all([put, zap, edit]);
  expect(
    await Promise.all([first, second, third, last, other.get(key)])
  ).toEqual([null, record, null, record, null]);
});

test('failed reads are retried after a cross-tab repair', async () => {
  const area = createInMemoryStorageArea({ [key]: 'broken' });
  const kv = new KvImplWeb('', area);
  const a = kv.get(key);
  const b = kv.get(key);
  const results = await Promise.allSettled([a, b]);
  expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  area.changeElsewhere(key, JSON.stringify(record));
  expect(await kv.get(key)).toEqual(record);
});

test('only consecutive nonessential snapshots share a serialization and write', async () => {
  const area = createInMemoryStorageArea();
  const set = spyOn(area, 'set');
  const kv = new KvImplWeb('', area);
  const writes = Array.from({ length: 100 }, (_, i) =>
    kv.put(key, { [attr]: i }, 'coalesce')
  );
  const before = kv.get(key);
  const after = kv.put(key, record, 'coalesce');
  await Promise.all([...writes, after]);
  expect(await before).toEqual({ [attr]: 99 });
  expect(await kv.get(key)).toEqual(record);
  expect(set).toHaveBeenCalledTimes(2);
  await Promise.all([kv.put(key, record), kv.put(key, record)]);
  expect(set).toHaveBeenCalledTimes(4);
});

test('a transaction and reset split queued snapshots, even in the same turn', async () => {
  const area = createInMemoryStorageArea();
  const kv = new KvImplWeb('', area);
  const first = kv.put(key, record, 'coalesce');
  const read = kv.tx((tx) => tx.get(key));
  const second = kv.put(key, { [attr]: 2 }, 'coalesce');
  const reset = kv.zap(key);
  const last = kv.put(key, { [attr]: 3 }, 'coalesce');
  await Promise.all([first, second, reset, last]);
  expect(await read).toEqual(record);
  expect(await kv.get(key)).toEqual({ [attr]: 3 });
});

test('joined callers observe the same refusal and later writes can retry', async () => {
  const area = createInMemoryStorageArea();
  spyOn(area, 'set').mockImplementationOnce(() => {
    throw new Error('quota');
  });
  const kv = new KvImplWeb('', area);
  const results = await Promise.allSettled([
    kv.put(key, record, 'coalesce'),
    kv.put(key, record, 'coalesce'),
  ]);
  expect(results.map((result) => result.status)).toEqual([
    'rejected',
    'rejected',
  ]);
  expect(await kv.get(key)).toBeNull();
  await kv.put(key, record, 'coalesce');
  expect(await kv.get(key)).toEqual(record);
});

test('a stored value is known at once unless a change is still waiting', async () => {
  const area = createInMemoryStorageArea({ [key]: JSON.stringify(record) });
  const kv = new KvImplWeb('', area);
  expect(kv.peek(key)).toEqual(record);
  const changes: readonly (() => Promise<unknown>)[] = [
    () => kv.put(key, { [attr]: 2 }),
    () => kv.put(key, { [attr]: 3 }, 'coalesce'),
    () => kv.tx((tx) => tx.put(key, { [attr]: 4 })),
    () => kv.zap(key),
  ];
  for (const change of changes) {
    const done = change();
    expect(kv.peek(key)).toBeUndefined();
    await done;
    expect(kv.peek(key)).toEqual(await kv.get(key));
  }
  const reading = kv.get(key);
  expect(kv.peek(key)).toBeNull();
  await reading;
});

test('a refused change is over, and a broken value is reported by whoever looks', async () => {
  const area = createInMemoryStorageArea({ [key]: 'broken' });
  spyOn(area, 'set').mockImplementationOnce(() => {
    throw new Error('quota');
  });
  const kv = new KvImplWeb('', area);
  await expect(kv.put(key, record)).rejects.toThrow('quota');
  expect(() => kv.peek(key)).toThrow();
  area.changeElsewhere(key, JSON.stringify(record));
  expect(kv.peek(key)).toEqual(record);
});
