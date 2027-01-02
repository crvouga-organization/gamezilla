import { expect, test } from 'bun:test';
import { createInMemoryStorageArea } from '@platform/browser-shared/in-memory-storage-area';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';

test('sizes lists what this prefix holds, counting each key and its value', async () => {
  const area = createInMemoryStorageArea();
  area.set('elsewhere', 'not ours');
  const kv = new KvImplWeb('mine.', area);
  await kv.put(asKeyword('kv.test/item'), {});
  expect([...kv.sizes()]).toEqual([
    ['kv.test/item', 'mine.kv.test/item'.length + '{}'.length],
  ]);
});
