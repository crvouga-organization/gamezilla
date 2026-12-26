import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { TtsClient } from '@platform/tts-client/tts-client';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';

const request = {
  text: 'Nice find.',
  voice: DEFAULT_TTS_VOICE,
  format: 'mp3',
} as const;
test('downloads once by hash without sending text or requesting synthesis', async () => {
  const calls: string[] = [];
  const client = new TtsClient({
    apiUrl: 'https://example.test/',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url, init) => {
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.body).toBeUndefined();
      calls.push(String(url));
      return new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } });
    },
  });
  const result = await client.loadRecording(request);
  expect(
    (await client.loadRecording({ ...request, text: ' Nice  find. ' })).cached
  ).toBe(true);
  expect(calls).toEqual([
    `https://example.test/api/tts/audio/${result.hash}.mp3`,
  ]);
});
test('missing recordings stay silent without a generation fallback', async () => {
  let calls = 0;
  const client = new TtsClient({
    apiUrl: '',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async () => {
      calls++;
      return new Response(null, { status: 404 });
    },
  });
  await expect(client.loadRecording(request)).rejects.toThrow('unavailable');
  expect(calls).toBe(1);
});

test('localRecordings returns an empty set on 404 for localhost without firing audio requests', async () => {
  const urls: string[] = [];
  const client = new TtsClient({
    apiUrl: 'http://127.0.0.1:4173',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      urls.push(String(url));
      return new Response('{"error":"not_found"}', { status: 404 });
    },
  });
  const available = await client.localRecordings(new AbortController().signal);
  expect(available).toBeDefined();
  expect(available?.size).toBe(0);
  await expect(
    client.preloadRecording({ ...request, available })
  ).rejects.toThrow('Recording not downloaded');
  expect(urls).toEqual(['http://127.0.0.1:4173/api/tts/recordings']);
});

test('trims multiple trailing slashes and handles long repeated slash runs in linear time', async () => {
  const repeatedSlashes = '/'.repeat(200_000);
  const cases = [
    {
      apiUrl: 'https://example.test///',
      expectedPrefix: 'https://example.test/api/tts/audio/',
    },
    {
      apiUrl: '///',
      expectedPrefix: '/api/tts/audio/',
    },
    {
      apiUrl: `https://example.test${repeatedSlashes}`,
      expectedPrefix: 'https://example.test/api/tts/audio/',
    },
    {
      apiUrl: `https://example.test${repeatedSlashes}a`,
      expectedPrefix: `https://example.test${repeatedSlashes}a/api/tts/audio/`,
    },
  ];

  for (const { apiUrl, expectedPrefix } of cases) {
    const calls: string[] = [];
    const client = new TtsClient({
      apiUrl,
      objectStore: new ObjectStoreImplInMemory(),
      fetch: async (url) => {
        calls.push(String(url));
        return new Response('mp3', {
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      },
    });
    const result = await client.loadRecording(request);
    expect(calls).toEqual([`${expectedPrefix}${result.hash}.mp3`]);
  }
});
