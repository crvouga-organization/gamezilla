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
