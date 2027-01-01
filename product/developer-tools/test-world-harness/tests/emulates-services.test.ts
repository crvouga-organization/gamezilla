import { expect, test } from 'bun:test';
import { readObjectBytes } from '@platform/object-store-shared/helpers';
import {
  createHarnessObjectStore,
  failNextHarnessObjectWrite,
} from '@product/test-world-harness/emulates-object-store';

const clock = { now: () => Date.parse('2024-06-01T00:00:00Z') };

// regression: aws-sdk-s3-bun-browser-conditions
test('S3 commands preserve exact binary bytes and isolate harnesses', async () => {
  const first = createHarnessObjectStore(clock);
  const other = createHarnessObjectStore(clock);
  const bytes = new Uint8Array([0, 255, 13, 10]);
  await first.put('example.bin', bytes, 'application/octet-stream');
  expect(await readObjectBytes(first, 'example.bin')).toEqual(bytes);
  expect(await readObjectBytes(other, 'example.bin')).toBeNull();
  expect(await first.listKeys('')).toEqual(['example.bin']);
  await first.delete('example.bin');
  expect(await first.get('example.bin')).toBeNull();
});

test('the injected storage outage rejects only the next write', async () => {
  const store = createHarnessObjectStore(clock);
  const write = () =>
    store.put('probe', new Uint8Array([1]), 'application/octet-stream');
  failNextHarnessObjectWrite(store);
  await expect(write()).rejects.toThrow();
  expect(await store.get('probe')).toBeNull();
  await write();
  expect(await readObjectBytes(store, 'probe')).toEqual(new Uint8Array([1]));
});
