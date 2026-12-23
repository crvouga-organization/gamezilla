import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { generateCompanion } from '@pkgs/tts-elevenlabs-server-ts/generate-companion';
import { companionScript } from '@pkgs/tts-root-shared-ts/companion-script';
import { DEFAULT_TTS_VOICE } from '@pkgs/tts-root-shared-ts/tts-voice';

test('a cold build writes each clip, a warm build needs no key, and repair only generates the missing clip', async () => {
  const store = new ObjectStoreImplInMemory();
  const lines = new Set<string>();
  const run = () =>
    generateCompanion(
      store,
      () => 'fixture',
      (url, init) =>
        new Promise((resolve) => {
          const urlText =
            typeof url === 'string'
              ? url
              : url instanceof URL
                ? url.href
                : url.url;
          expect(urlText).toContain(DEFAULT_TTS_VOICE.voiceId);
          const body = init?.body;
          if (typeof body !== 'string')
            throw new Error('expected string request body');
          lines.add(body);
          resolve(
            new Response(new Uint8Array([255, 251, 144, 0]), {
              headers: { 'Content-Type': 'audio/mpeg' },
            })
          );
        })
    );
  const count = Object.values(companionScript).flat().length;
  expect((await run()).generated).toBe(count);
  expect(lines.size).toBe(count);
  const keys = await store.listKeys('tts-audio/elevenlabs/');
  expect(keys.length).toBe(count);
  const unexpected = () => {
    throw new Error('Cache hit should not need credentials or HTTP');
  };
  expect(
    (await generateCompanion(store, unexpected, unexpected)).generated
  ).toBe(0);
  for (const key of keys.slice(0, 1)) await store.delete(key);
  expect((await run()).generated).toBe(1);
});

test('a failed generation is never cached', async () => {
  const store = new ObjectStoreImplInMemory();
  await expect(
    generateCompanion(
      store,
      () => 'fixture',
      () =>
        new Promise((resolve) => {
          resolve(new Response(null, { status: 429 }));
        })
    )
  ).rejects.toThrow('429');
  expect(await store.listKeys()).toEqual([]);
});

test('a stopped build keeps what it made and the next one finishes the rest', async () => {
  const store = new ObjectStoreImplInMemory();
  let calls = 0;
  const synthesize = () => {
    calls++;
    return Promise.resolve(
      new Response(new Uint8Array([255, 251, 144, 0]), {
        headers: { 'Content-Type': 'audio/mpeg' },
      })
    );
  };
  const key = () => 'fixture';
  const first = await generateCompanion(
    store,
    key,
    synthesize,
    () => calls >= 4
  );
  expect(first.generated).toBeGreaterThanOrEqual(4);
  expect(first.deferred).toBe(first.total - first.generated);
  expect((await store.listKeys()).length).toBe(first.generated);
  const second = await generateCompanion(store, key, synthesize);
  expect(second.generated).toBe(first.deferred);
  expect(second.deferred).toBe(0);
});

test('normalized bytes are stored on cache misses and warm runs skip normalization', async () => {
  const store = new ObjectStoreImplInMemory();
  let normalizedCalls = 0;
  const raw = new Uint8Array([255, 251, 144, 0]);
  const mastered = new Uint8Array([255, 251, 144, 99]);
  const synthesize = () =>
    Promise.resolve(
      new Response(raw, { headers: { 'Content-Type': 'audio/mpeg' } })
    );
  const first = await generateCompanion(store, () => 'fixture', synthesize, {
    shouldStop: () => normalizedCalls >= 1,
    normalize: (bytes) =>
      new Promise((resolve) => {
        expect(bytes).toEqual(raw);
        normalizedCalls++;
        resolve(mastered);
      }),
  });
  expect(first.generated).toBeGreaterThanOrEqual(1);
  const keys = await store.listKeys('tts-audio/elevenlabs/');
  expect(keys.length).toBe(first.generated);
  for (const key of keys) {
    const stored = await store.get(key);
    expect(stored).not.toBeNull();
    if (!stored) continue;
    expect(
      new Uint8Array(await new Response(stored.body).arrayBuffer())
    ).toEqual(mastered);
  }
  const previousCalls = normalizedCalls;
  let checked = 0;
  await generateCompanion(store, () => 'fixture', synthesize, {
    shouldStop: () => checked++ >= keys.length,
    normalize: (bytes) =>
      new Promise((resolve) => {
        normalizedCalls++;
        resolve(bytes);
      }),
  });
  expect(normalizedCalls).toBe(previousCalls);
});
