import { describe, expect, test } from 'bun:test';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { parseKvRecordFromUnknown } from '@pkgs/kv-root-shared-ts/assert-kv-record';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { runKvContractTests } from '@pkgs/kv-root-shared-ts/kv-contract';
import { KV_TABLE, kvSchema } from '@pkgs/kv-root-shared-ts/tables';

describe('parseKvRecordFromUnknown', () => {
  test('parses JSON string with keyword keys into KvRecord', () => {
    const r = parseKvRecordFromUnknown(
      assert,
      '{"kv.contract/value":"1"}',
      'parseKvRecordFromUnknown test'
    );
    expect(r[asKeyword('kv.contract/value')]).toBe('1');
  });
});

describe('KvImplInMemory (port suite)', () => {
  runKvContractTests(() => new KvImplInMemory());
});

describe('kvSchema', () => {
  test('registers the kv table definition', () => {
    expect(KV_TABLE).toBe('kv');
    expect(kvSchema.snapshot().tables[KV_TABLE]).toEqual({
      key: 'text',
      value: 'json',
    });
  });
});

describe('KvImplInMemory faults, transactions and reset', () => {
  test('armFault rejects only the next operation', async () => {
    const kv = new KvImplInMemory();
    const key = asKeyword('kv.test/item');
    const val = asKeyword('kv.test/value');
    await kv.put(key, { [val]: 'ok' });

    kv.armFault(new Error('armed boom'));
    await expect(kv.get(key)).rejects.toThrow('armed boom');
    expect(await kv.get(key)).toEqual({ [val]: 'ok' });
  });

  test('onFault throws when returning an Error and passes when returning null', async () => {
    let shouldFail = true;
    const kv = new KvImplInMemory({
      onFault: () => (shouldFail ? new Error('hook fault') : null),
    });
    const key = asKeyword('kv.test/hook');
    const val = asKeyword('kv.test/value');

    await expect(kv.put(key, { [val]: '1' })).rejects.toThrow('hook fault');
    shouldFail = false;
    await kv.put(key, { [val]: '1' });
    expect(await kv.get(key)).toEqual({ [val]: '1' });
  });

  test('clearForTest removes all stored records', async () => {
    const kv = new KvImplInMemory();
    const key = asKeyword('kv.test/clear');
    const val = asKeyword('kv.test/value');
    await kv.put(key, { [val]: 'present' });
    kv.clearForTest();
    expect(await kv.get(key)).toBeNull();
  });
});

function nestedTx(): Promise<string> {
  return Promise.resolve('nested');
}

test('KvImplInMemory tx supports get, put, zap and rejects nested transactions', async () => {
  const kv = new KvImplInMemory();
  const key = asKeyword('kv.test/tx');
  const val = asKeyword('kv.test/value');
  await kv.tx(async (tx) => {
    expect(await tx.get(key)).toBeNull();
    await tx.put(key, { [val]: 'inside' });
    expect(await tx.get(key)).toEqual({ [val]: 'inside' });
    await expect(tx.tx(nestedTx)).rejects.toThrow('nested transaction');
    await tx.zap(key);
    expect(await tx.get(key)).toBeNull();
  });
});
