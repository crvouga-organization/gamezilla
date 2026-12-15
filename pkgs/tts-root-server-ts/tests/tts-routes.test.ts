import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createCompanionAudioApp } from '@pkgs/tts-root-server-ts/tts-routes';

test('only immutable generated companion MP3s are served', async () => {
  const store = new ObjectStoreImplInMemory();
  const app = createCompanionAudioApp(store);
  const file = 'a'.repeat(32) + '.mp3';
  const url = '/tts/audio/' + file;
  expect(
    (await app.request('/tts/synthesize', { method: 'POST' })).status
  ).toBe(404);
  expect((await app.request('/tts/audio/other')).status).toBe(404);
  expect((await app.request(url)).status).toBe(404);
  await store.put(
    'shared/tts-audio/elevenlabs/' + file,
    new Uint8Array([42]),
    'audio/mpeg'
  );
  const res = await app.request(url);
  expect(res.headers.get('Cache-Control')).toContain('immutable');
  expect(res.headers.get('Content-Type')).toBe('audio/mpeg');
  expect(res.headers.get('Content-Length')).toBe('1');
  expect(await res.text()).toBe('*');
});

test('only local stacks list generated recording files', async () => {
  const store = new ObjectStoreImplInMemory();
  const file = 'b'.repeat(32) + '.mp3';
  const path = '/tts/recordings';
  expect((await createCompanionAudioApp(store).request(path)).status).toBe(404);
  const app = createCompanionAudioApp(store, true);
  expect(await (await app.request(path)).json()).toEqual([]);
  for (const key of [file, 'other.mp3', '../private']) {
    await store.put(
      'shared/tts-audio/elevenlabs/' + key,
      new Uint8Array([1]),
      'audio/mpeg'
    );
  }
  expect(await (await app.request(path)).json()).toEqual([file]);
});
