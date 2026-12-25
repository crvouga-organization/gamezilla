import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  TTS_AUDIO_INDEX_KEY,
  TtsAudioCache,
} from '@platform/tts-client/tts-audio-cache';
import { TtsClient } from '@platform/tts-client/tts-client';

const clip = new Uint8Array(5);
const one = { maxEntries: 1, maxBytes: 100 };

test('a lookup precedes maintenance and disposal cancels a partially scanned directory', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  for (let i = 0; i < 100; i++) await store.put(String(i), clip, 'x');
  const list = spyOn(store, 'listKeys');
  const get = spyOn(store, 'get');
  const cache = new TtsAudioCache(store, undefined, timers);
  expect(await cache.contains('missing')).toBe(false);
  expect(list).not.toHaveBeenCalled();
  clock.advance(0);
  // Let the first batch of immediate storage promises finish, without advancing timers.
  for (let i = 0; i < 500; i++) await Promise.resolve();
  expect(list).toHaveBeenCalledTimes(1);
  expect(cache.keys()).toHaveLength(32);
  const before = get.mock.calls.length;
  cache.dispose();
  await cache.settled();
  expect(clock.pendingOneShotCount()).toBe(0);
  expect(get).toHaveBeenCalledTimes(before);
  expect(await store.head(TTS_AUDIO_INDEX_KEY)).toBe(true);
});

test('disposing the client during a pending listing prevents further adoption or deletion', async () => {
  const store = new ObjectStoreImplInMemory();
  const started = Promise.withResolvers<void>();
  const listing = Promise.withResolvers<readonly string[]>();
  spyOn(store, 'listKeys').mockImplementation(() => {
    started.resolve();
    return listing.promise;
  });
  const get = spyOn(store, 'get');
  const client = new TtsClient({
    apiUrl: '',
    objectStore: store,
    fetch: async () => new Response(),
  });
  await client.audioCache.contains('missing');
  await started.promise;
  client.dispose();
  listing.resolve(['tts/a', 'tts/b']);
  await client.audioCache.settled();
  expect(get).toHaveBeenCalledTimes(2);
});

test('eviction deletes bounded batches and never removes a queued replacement', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const remove = spyOn(store, 'deleteMany');
  const cache = new TtsAudioCache(store, one, timers);
  for (let i = 0; i < 100; i++) await cache.write(String(i), clip, 'x');
  await cache.write('0', new Uint8Array(3), 'x');
  expect(cache.keys()).toEqual(['0']);
  expect(remove).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) {
    clock.advance(0);
    for (let j = 0; j < 100; j++) await Promise.resolve();
  }
  await cache.settled();
  expect(remove.mock.calls.map(([keys]) => keys.length)).toEqual([
    32, 32, 32, 3,
  ]);
  expect(await store.listKeys()).toEqual(['0', TTS_AUDIO_INDEX_KEY]);
  expect(await cache.contains('0')).toBe(true);
  cache.dispose();
});

test('a replacement waits for the delete in flight and settled waits for physical removal', async () => {
  const store = new ObjectStoreImplInMemory();
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const remove = store.deleteMany.bind(store);
  spyOn(store, 'deleteMany').mockImplementationOnce(async (keys) => {
    started.resolve();
    await resume.promise;
    await remove(keys);
  });
  const cache = new TtsAudioCache(store, one);
  await cache.write('a', clip, 'x');
  await cache.write('b', clip, 'x');
  await started.promise;
  let settled = false;
  const pending = cache.settled().then(() => {
    settled = true;
  });
  const replacement = cache.write('a', new Uint8Array(3), 'x');
  await cache.contains('b');
  expect(settled).toBe(false);
  resume.resolve();
  await Promise.all([pending, replacement]);
  await cache.settled();
  expect(await store.listKeys()).toEqual(['a', TTS_AUDIO_INDEX_KEY]);
  expect(await cache.contains('a')).toBe(true);
  cache.dispose();
});

test('timer, settled and disposal flush the latest index without duplicate writes', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const cache = new TtsAudioCache(store, undefined, timers);
  await cache.write('a', clip, 'x');
  await cache.write('b', clip, 'x');
  const write = spyOn(store, 'put');
  clock.advance(0);
  expect(write).not.toHaveBeenCalled();
  clock.advance(100);
  await Promise.resolve();
  expect(write).toHaveBeenCalledTimes(1);
  await cache.settled();
  await cache.contains('b');
  await cache.settled();
  expect(write).toHaveBeenCalledTimes(1);
  await cache.contains('a');
  cache.dispose();
  await cache.settled();
  expect(await readUtf8(store, TTS_AUDIO_INDEX_KEY)).toBe('[["b",5],["a",5]]');
  expect(write).toHaveBeenCalledTimes(2);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('disposal flushes edits made during a slow index write in order', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const cache = new TtsAudioCache(store, undefined, timers);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  await cache.write('first', clip, 'x');
  const put = store.put.bind(store);
  const writes = spyOn(store, 'put').mockImplementationOnce(async (...args) => {
    started.resolve();
    await resume.promise;
    await put(...args);
  });
  clock.advance(100);
  await started.promise;
  await cache.write('last', clip, 'x');
  cache.dispose();
  expect(writes).toHaveBeenCalledTimes(2);
  resume.resolve();
  await cache.settled();
  expect(writes).toHaveBeenCalledTimes(3);
  expect(await readUtf8(store, TTS_AUDIO_INDEX_KEY)).toBe(
    '[["first",5],["last",5]]'
  );
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('disposal cancels the next batch after an in-flight removal', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const cache = new TtsAudioCache(store, one, timers);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const remove = spyOn(store, 'deleteMany').mockImplementation(() => {
    started.resolve();
    return resume.promise;
  });
  for (let i = 0; i < 100; i++) await cache.write(String(i), clip, 'x');
  clock.advance(0);
  await started.promise;
  cache.dispose();
  resume.resolve();
  await cache.settled();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('truncated audio stays absent after immediate disposal and restart', async () => {
  const { timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const key = 'b'.repeat(32);
  const cache = new TtsAudioCache(store, undefined, timers);
  await cache.write(key, clip, 'x');
  await store.put(key, new Uint8Array(2), 'x');
  expect(await cache.contains(key)).toBe(false);
  cache.dispose();
  await cache.settled();
  const reopened = new TtsAudioCache(store);
  expect(await reopened.contains(key)).toBe(false);
  await reopened.settled();
});
