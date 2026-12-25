import { describe, expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createOpfsObjectStore } from '@platform/object-store-opfs-shared/impl-opfs';
import { createMemoryOpfsRoot } from '@platform/object-store-opfs-shared/memory-opfs';
import { objectSize, readBytes } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { lazyObjectStore } from '@platform/object-store-shared/lazy-object-store';
import { runObjectStoreContractTests } from '@platform/object-store-shared/object-store-contract';

describe('ObjectStore — ObjectStoreImplOpfs (port suite)', () => {
  runObjectStoreContractTests(() =>
    createOpfsObjectStore({
      baseDir: 'opfs-test',
      getRoot: () => Promise.resolve(createMemoryOpfsRoot()),
    })
  );
});

describe('ObjectStoreImplOpfs', () => {
  test('nested keys live in nested directories under baseDir', async () => {
    const root = createMemoryOpfsRoot();
    const store = createOpfsObjectStore({
      baseDir: 'snapshots',
      getRoot: () => Promise.resolve(root),
    });
    await store.put(
      'a/b/c.json',
      new TextEncoder().encode('{}'),
      'application/json'
    );

    const base = await root.getDirectoryHandle('snapshots');
    const a = await base.getDirectoryHandle('a');
    const b = await a.getDirectoryHandle('b');
    const names: string[] = [];
    for await (const name of b.keys()) names.push(name);
    expect(names.sort()).toEqual(['c.json.bin', 'c.json.meta']);

    const stored = await store.get('a/b/c.json');
    expect(stored?.contentType).toBe('application/json');
    expect(
      new TextDecoder().decode(await readBytes(present(stored, 'stored').body))
    ).toBe('{}');
    expect([...(await store.listKeys('a/'))]).toEqual(['a/b/c.json']);
  });

  test('two stores with different baseDir do not see each other', async () => {
    const root = createMemoryOpfsRoot();
    const getRoot = () => Promise.resolve(root);
    const one = createOpfsObjectStore({ baseDir: 'one', getRoot });
    const two = createOpfsObjectStore({ baseDir: 'two', getRoot });
    await one.put('k', new Uint8Array([1]), 'text/plain');
    expect(await two.head('k')).toBe(false);
    expect([...(await two.listKeys())]).toEqual([]);
  });

  test('rejects multi-segment baseDir', () => {
    expect(() =>
      createOpfsObjectStore({
        baseDir: 'a/b',
        getRoot: () => Promise.resolve(createMemoryOpfsRoot()),
      })
    ).toThrow('single path segment');
  });

  test('missing .meta sidecar falls back to octet-stream', async () => {
    const root = createMemoryOpfsRoot();
    const store = createOpfsObjectStore({
      baseDir: 'x',
      getRoot: () => Promise.resolve(root),
    });
    await store.put('k', new Uint8Array([7]), 'text/plain');
    const base = await root.getDirectoryHandle('x');
    await base.removeEntry('k.meta');
    const stored = await store.get('k');
    expect(stored?.contentType).toBe('application/octet-stream');
    expect(stored?.size).toBe(1);
  });
});

async function storeWithWatchedTtsDir(): Promise<{
  readonly store: ObjectStore;
  readonly ttsScans: () => number;
}> {
  const root = createMemoryOpfsRoot();
  const seed = createOpfsObjectStore({
    baseDir: 'app',
    getRoot: () => Promise.resolve(root),
  });
  const bytes = new Uint8Array([1]);
  await seed.put('observability/outbox/1.json', bytes, 'application/json');
  await seed.put('observability/outbox/2.json', bytes, 'application/json');
  await seed.put('observability/other.json', bytes, 'application/json');
  await seed.put('tts/voice/clip.mp3', bytes, 'audio/mpeg');

  const base = await root.getDirectoryHandle('app');
  const tts = await base.getDirectoryHandle('tts');
  const originalKeys = tts.keys.bind(tts);
  let scans = 0;
  tts.keys = () => {
    scans++;
    return originalKeys();
  };
  const realGet = base.getDirectoryHandle.bind(base);
  base.getDirectoryHandle = (name, options) =>
    name === 'tts' ? Promise.resolve(tts) : realGet(name, options);
  const store = createOpfsObjectStore({
    baseDir: 'app',
    getRoot: () =>
      Promise.resolve({
        ...root,
        getDirectoryHandle: () => Promise.resolve(base),
      }),
  });
  return { store, ttsScans: () => scans };
}

describe('ObjectStoreImplOpfs listKeys', () => {
  test('a prefix walks only its own subtree', async () => {
    const { store, ttsScans } = await storeWithWatchedTtsDir();
    expect([...(await store.listKeys('observability/outbox/'))]).toEqual([
      'observability/outbox/1.json',
      'observability/outbox/2.json',
    ]);
    expect([...(await store.listKeys('observability/o'))]).toEqual([
      'observability/other.json',
      'observability/outbox/1.json',
      'observability/outbox/2.json',
    ]);
    expect(ttsScans()).toBe(0);
  });

  test('a missing or malformed prefix lists nothing', async () => {
    const { store, ttsScans } = await storeWithWatchedTtsDir();
    expect([...(await store.listKeys('missing/dir/'))]).toEqual([]);
    expect([...(await store.listKeys('a//b'))]).toEqual([]);
    expect(ttsScans()).toBe(0);
  });

  test('no prefix still walks the whole store', async () => {
    const { store, ttsScans } = await storeWithWatchedTtsDir();
    expect(await store.listKeys()).toContain('tts/voice/clip.mp3');
    expect(ttsScans()).toBe(1);
  });
});

test('lazy prefixed size reads the live OPFS file length without reading audio or its sidecar', async () => {
  const root = createMemoryOpfsRoot();
  const store = createOpfsObjectStore({
    baseDir: 'media',
    getRoot: () => Promise.resolve(root),
  });
  const audio = lazyObjectStore(async () => store).withPrefix('audio');
  const get = spyOn(store, 'get');
  expect(await objectSize(audio, 'cue')).toBeNull();
  await audio.put('cue', new Uint8Array(40), 'audio/mpeg');
  expect(await objectSize(audio, 'cue')).toBe(40);
  expect(await objectSize(store, 'cue')).toBeNull();
  await audio.put('cue', new Uint8Array(2), 'audio/mpeg');
  expect(await objectSize(audio, 'cue')).toBe(2);
  await audio.delete('cue');
  expect(await objectSize(audio, 'cue')).toBeNull();
  expect(get).not.toHaveBeenCalled();
});

test('cancelling a lazy prefixed listing closes the active OPFS iterator', async () => {
  const controller = new AbortController();
  const root = createMemoryOpfsRoot();
  const base = await root.getDirectoryHandle('cache', { create: true });
  const audio = await base.getDirectoryHandle('audio', { create: true });
  root.getDirectoryHandle = () => Promise.resolve(base);
  base.getDirectoryHandle = () => Promise.resolve(audio);
  const visited: string[] = [];
  audio.keys = async function* () {
    for (const key of ['a.bin', 'b.bin', 'c.bin']) {
      visited.push(key);
      if (key === 'b.bin') controller.abort(new Error('closed'));
      yield key;
    }
  };
  const store = lazyObjectStore(async () =>
    createOpfsObjectStore({
      baseDir: 'cache',
      getRoot: () => Promise.resolve(root),
    })
  ).withPrefix('audio');
  await expect(store.listKeys('', controller.signal)).rejects.toThrow('closed');
  expect(visited).toEqual(['a.bin', 'b.bin']);
});
