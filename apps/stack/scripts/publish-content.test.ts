import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { publishContent } from './publish-content';
import { textFile } from './release-files';

const key = 'a'.repeat(32);
const index = textFile('index.json', JSON.stringify({ chess: key }));
test('publish all blobs before exposing an index and keep the prior set on failure', async () => {
  const store = new ObjectStoreImplInMemory();
  const file = textFile(key + '.json', '{}');
  await publishContent(store, 'answers', [file, index]);
  const next = 'b'.repeat(32);
  const replacement = textFile('index.json', JSON.stringify({ chess: next }));
  await expect(
    publishContent(store, 'answers', [file, replacement])
  ).rejects.toThrow('Incomplete');
  const write = store.put.bind(store);
  store.put = async (name, bytes, type) => {
    if (name.endsWith(next + '.json')) throw new Error('offline');
    return write(name, bytes, type);
  };
  await expect(
    publishContent(store, 'answers', [
      textFile(next + '.json', '{}'),
      replacement,
    ])
  ).rejects.toThrow('offline');
  expect(
    await new Response((await store.get('answers/index.json'))?.body).text()
  ).toBe(JSON.stringify({ chess: key }));
  expect(await store.head('answers/' + file.name)).toBe(true);
});
test('voice publication restricts file names and preserves the last nonempty index', async () => {
  const store = new ObjectStoreImplInMemory();
  await publishContent(store, 'voice', [textFile(key + '.mp3', 'sample')]);
  await expect(publishContent(store, 'voice', [])).rejects.toThrow('empty');
  await expect(
    publishContent(store, 'voice', [textFile('../private', 'data')])
  ).rejects.toThrow('Invalid');
  expect(
    await new Response((await store.get('voice/index.json'))?.body).json()
  ).toEqual([key + '.mp3']);
});

test('an unchanged index needs no writes, a missing immutable object is restored', async () => {
  const store = new ObjectStoreImplInMemory();
  const files = [textFile(key + '.json', '{}'), index];
  await publishContent(store, 'answers', files);
  const write = store.put.bind(store);
  const written: string[] = [];
  store.put = async (name, ...args) => {
    written.push(name);
    await write(name, ...args);
  };
  await publishContent(store, 'answers', files);
  expect(written).toEqual([]);
  await store.delete('answers/' + key + '.json');
  await publishContent(store, 'answers', files);
  expect(written).toEqual(['answers/' + key + '.json']);
});
