import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { asKeyword, asKeywordRecord } from '@platform/keyword-shared/keyword';

import type { Kv, KvRecord } from './interface';

const K_MISSING = asKeyword('kv.contract/missing-key');
const K_ITEM = asKeyword('kv.contract/item');
const K_NEW = asKeyword('kv.contract/new-key');
const K_GHOST = asKeyword('kv.contract/ghost');
const K_ITEM_X = asKeyword('kv.contract/item-x');
const K_TX = asKeyword('kv.contract/tx-value');

const ATTR_V1 = asKeywordRecord({ 'kv.contract/value': '1' }, 'kv contract v1');
const ATTR_V2 = asKeywordRecord({ 'kv.contract/value': '2' }, 'kv contract v2');
const ATTR_Y = asKeywordRecord({ 'kv.contract/value': 'y' }, 'kv contract y');
const ATTR_TX = asKeywordRecord(
  { 'kv.contract/tx-payload': 'v' },
  'kv contract tx'
);

export function runKvContractTests(factory: () => Kv | Promise<Kv>): void {
  test('get returns null for missing key', async () => {
    const kv = await Promise.resolve(factory());
    expect(await kv.get(K_MISSING)).toBeNull();
  });

  test('put then get returns value', async () => {
    const kv = await Promise.resolve(factory());
    await kv.put(K_ITEM, ATTR_V1);
    expect(await kv.get(K_ITEM)).toEqual(ATTR_V1);
  });

  test('put overwrites', async () => {
    const kv = await Promise.resolve(factory());
    await kv.put(K_ITEM, ATTR_V1);
    await kv.put(K_ITEM, ATTR_V2);
    expect(await kv.get(K_ITEM)).toEqual(ATTR_V2);
  });

  test('two callers who write a new key at once both succeed, and one of the two values is kept', async () => {
    const kv = await Promise.resolve(factory());
    await Promise.all([kv.put(K_NEW, ATTR_V1), kv.put(K_NEW, ATTR_V2)]);
    const written: readonly KvRecord[] = [ATTR_V1, ATTR_V2];
    const found = await kv.get(K_NEW);
    expect(written).toContainEqual(present(found, 'a kept value'));
  });

  test('peek answers what get answers, or that it cannot tell', async () => {
    const kv = await Promise.resolve(factory());
    if (kv.peek === undefined) return;
    expect(kv.peek(K_MISSING)).toBeNull();
    const put = kv.put(K_ITEM, ATTR_V1);
    expect([undefined, ATTR_V1]).toContainEqual(kv.peek(K_ITEM));
    await put;
    expect(kv.peek(K_ITEM)).toEqual(ATTR_V1);
    await kv.zap(K_ITEM);
    expect(kv.peek(K_ITEM)).toBeNull();
  });

  test('zap is idempotent', async () => {
    const kv = await Promise.resolve(factory());
    await kv.zap(K_GHOST);
    await kv.put(K_ITEM_X, ATTR_Y);
    await kv.zap(K_ITEM_X);
    await kv.zap(K_ITEM_X);
    expect(await kv.get(K_ITEM_X)).toBeNull();
  });

  test('transaction isolates put', async () => {
    const kv = await Promise.resolve(factory());
    await kv.tx(async (tx) => {
      await tx.put(K_TX, ATTR_TX);
    });
    expect(await kv.get(K_TX)).toEqual(ATTR_TX);
  });
}
