import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { PACK_FROM_CHARACTERS } from '@platform/room-adapter-durable-object-shared/packed-rows';
import { PackedStorage } from '@platform/room-adapter-durable-object-shared/packed-storage';
import fc from 'fast-check';
import { MemoryKv } from './memory-kv';
import { confirmed, play, playInTurn, savedLog, twoPhones } from './turns';

const opened = () => {
  const kv = new MemoryKv();
  return { kv, rows: new PackedStorage(kv) };
};

const isPacked = (row: unknown): boolean =>
  JSON.stringify(row)?.startsWith('{"_packed":') === true;

const long = (text: string): string =>
  text.repeat(Math.ceil(PACK_FROM_CHARACTERS / text.length));

type Rows = Readonly<Record<string, unknown>>;

const anyRow = fc.oneof(
  fc.jsonValue(),
  fc.record({ of: fc.jsonValue(), long: fc.string().map((s) => long(`${s}é`)) })
);
const anyRows = fc.dictionary(fc.string(), anyRow, { minKeys: 1, maxKeys: 8 });

async function written(rows: Rows, isTogether: boolean) {
  const { kv, rows: packed } = opened();
  const plain = new MemoryKv();
  for (const store of [packed, plain])
    await store.transaction(async (tx) => {
      if (isTogether) return tx.put(rows);
      for (const [key, row] of Object.entries(rows)) await tx.put(key, row);
    });
  return { kv, packed, plain };
}

async function readsBackWhatWasWritten(rows: Rows, isTogether: boolean) {
  const { kv, packed, plain } = await written(rows, isTogether);
  const told = [...(await packed.transaction((tx) => tx.list()))];
  expect(told).toEqual(
    [...(await plain.list())].map(([key, row]) => [
      key,
      JSON.parse(JSON.stringify(row)),
    ])
  );
  const last = { reverse: true, limit: 2 };
  expect([...(await packed.list(last)).keys()]).toEqual([
    ...(await plain.list(last)).keys(),
  ]);
  for (const [key, row] of told) {
    expect(await packed.get(key)).toEqual(row);
    expect(isPacked(kv.values.get(key))).toBe(
      JSON.stringify(row).length >= PACK_FROM_CHARACTERS
    );
  }
}

describe('a room stores long rows packed', () => {
  test('and reads every row back as it was written, in the same order', () =>
    assertProperty(
      'packed rows round trip',
      fc.asyncProperty(anyRows, fc.boolean(), readsBackWhatWasWritten)
    ));

  test('and still reads the rows that were stored before', async () => {
    const { kv, rows } = opened();
    const before = { seq: 1, event: { note: long('before ') } };
    kv.values.set('a', before);
    await rows.put('b', { ...before, seq: 2 });
    expect([...(await rows.list()).values()]).toEqual([
      before,
      { ...before, seq: 2 },
    ]);
  });

  test('all or none of them', async () => {
    const { rows } = opened();
    await rows.put('a', long('kept '));
    const interrupted = rows.transaction(async (tx) => {
      await tx.put('a', long('lost '));
      await tx.delete('a');
      throw new Error('interrupted');
    });
    await expect(interrupted).rejects.toThrow('interrupted');
    expect(await rows.get<string>('a')).toBe(long('kept '));
    expect(await rows.delete('a')).toBe(true);
    expect(await rows.get('a')).toBeUndefined();
  });
});

describe('a game with long moves', () => {
  const note = long('a long story about this move ');

  test('takes little room and is whole after the room slept or crashed', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    const written = () => JSON.stringify([...world.kv.values]).length;
    for (let move = 0; move < 8; move += 1)
      await play(world, move % 2 === 0 ? alice : bob, { note });
    expect(await savedLog(world)).toHaveLength(1);
    await world.crash();
    for (const phone of phones) await world.reconnect(phone);
    expect(phones.map(confirmed)).toEqual([8, 8]);
    expect(await savedLog(world)).toHaveLength(8);
    await world.sleep();
    await playInTurn(world, phones, 2);
    await world.leave(alice, bob);
    expect(await savedLog(world)).toHaveLength(10);
    expect([...world.kv.values.values()].some(isPacked)).toBe(true);
    expect(written()).toBeLessThan(8 * note.length);
    expect(world.failures).toEqual([]);
  });

  test('names nobody anymore who had their account deleted', async () => {
    const { world, alice, bob } = await twoPhones();
    await world.leave(bob);
    await play(world, alice, { note: long('alice was here ') });
    const erased = await world.serve({
      operation: 'erase',
      identity: 'alice',
      replacement: 'somebody',
    });
    expect(erased.ok).toBe(true);
    const told = JSON.stringify(await savedLog(world));
    expect(told).toContain('somebody was here');
    expect(told).not.toContain('alice');
  });
});
