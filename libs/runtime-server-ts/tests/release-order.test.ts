import { expect, test } from 'bun:test';
import {
  claimDataRelease,
  parseSequence,
  recordedSequence,
  type SequenceStore,
} from '@libs/runtime-server-ts/release-order';

function memoryStore(): SequenceStore {
  let record: Awaited<ReturnType<SequenceStore['get']>> = null;
  return {
    get: () => Promise.resolve(record),
    put: (_key, value) =>
      new Promise<void>((resolve) => {
        record = value;

        resolve();
      }),
  };
}

async function publishInOrder(
  order: readonly number[]
): Promise<readonly number[]> {
  const store = memoryStore();
  const published: number[] = [];
  for (const sequence of order) {
    if ((await claimDataRelease(store, sequence)) === 'claimed') {
      published.push(sequence);
    }
  }
  return published;
}

test('two overlapping builds publish the newer data last in every arrival order', async () => {
  expect(await publishInOrder([1, 2])).toEqual([1, 2]);
  expect(await publishInOrder([2, 1])).toEqual([2]);
});

test('three overlapping builds in all six orders never publish older data after newer', async () => {
  const orders = [
    [1, 2, 3],
    [1, 3, 2],
    [2, 1, 3],
    [2, 3, 1],
    [3, 1, 2],
    [3, 2, 1],
  ];
  for (const order of orders) {
    const published = await publishInOrder(order);
    expect(published.at(-1)).toBe(3);
    expect(published).toEqual([...published].sort((a, b) => a - b));
  }
});

test('a rerun of an applied sequence publishes again, an older rerun never does', async () => {
  expect(await publishInOrder([5, 5])).toEqual([5, 5]);
  expect(await publishInOrder([5, 4, 5])).toEqual([5, 5]);
});

function everySequenceOfLength(length: number): readonly (readonly number[])[] {
  const values = [1, 2, 3, 4];
  let sequences: readonly (readonly number[])[] = [[]];
  for (let step = 0; step < length; step += 1) {
    sequences = sequences.flatMap((prefix) =>
      values.map((value) => [...prefix, value])
    );
  }
  return sequences;
}

test('every interleaving of up to five builds publishes non-decreasing sequences ending at the newest', async () => {
  for (let length = 1; length <= 5; length += 1) {
    for (const order of everySequenceOfLength(length)) {
      const published = await publishInOrder(order);
      const sorted = [...published].sort((a, b) => a - b);
      expect(published).toEqual(sorted);
      expect(published.at(-1)).toBe(Math.max(...order));
    }
  }
});

test('the recorded sequence starts at zero and follows the newest claim', async () => {
  const store = memoryStore();
  expect(await recordedSequence(store)).toBe(0);
  await claimDataRelease(store, 7);
  await claimDataRelease(store, 3);
  expect(await recordedSequence(store)).toBe(7);
});

test('only a positive integer run number is a release sequence', () => {
  expect(parseSequence(' 42 ')).toBe(42);
  for (const raw of [
    undefined,
    '',
    '0',
    '-1',
    '1.5',
    'abc',
    '1e3',
    '0x10',
    '9007199254740992',
  ]) {
    expect(() => parseSequence(raw)).toThrow('positive integer');
  }
});

test('an invalid claim or damaged sequence cannot reset the release order', async () => {
  const store = memoryStore();
  await claimDataRelease(store, 9);
  for (const sequence of [
    0,
    -1,
    1.2,
    Number.NaN,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    await expect(claimDataRelease(store, sequence)).rejects.toThrow(
      'positive integer'
    );
  }
  expect(await recordedSequence(store)).toBe(9);
  const damaged: SequenceStore = {
    get: () => Promise.resolve({}),
    put: () => Promise.reject(new Error('unexpected write')),
  };
  await expect(claimDataRelease(damaged, 1)).rejects.toThrow(
    'invalid stored release sequence'
  );
});
