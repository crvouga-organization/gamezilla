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
    recordingsUrl: 'https://example.test/voice/',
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
  expect(calls).toEqual([`https://example.test/voice/${result.hash}.mp3`]);
});
test('missing recordings stay silent without a generation fallback', async () => {
  let calls = 0;
  const client = new TtsClient({
    recordingsUrl: '',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async () => {
      calls++;
      return new Response(null, { status: 404 });
    },
  });
  await expect(client.loadRecording(request)).rejects.toThrow('unavailable');
  expect(calls).toBe(1);
});

async function listing(answer: () => Response) {
  const urls: string[] = [];
  const client = new TtsClient({
    recordingsUrl: 'https://example.test/voice',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      urls.push(String(url));
      return answer();
    },
  });
  const available = await client.availableRecordings(
    new AbortController().signal
  );
  return { client, urls, available };
}

test('a folder without recordings is asked for its list once and for no recording', async () => {
  const { client, urls, available } = await listing(
    () => new Response('{"error":"not_found"}', { status: 404 })
  );
  expect(available).toEqual(new Set());
  await expect(
    client.preloadRecording({ ...request, available })
  ).rejects.toThrow('Recording not downloaded');
  expect(urls).toEqual(['https://example.test/voice/index.json']);
});

test('a list that cannot be trusted is no list', async () => {
  const file = `${'a'.repeat(32)}.mp3`;
  expect((await listing(() => Response.json([file]))).available).toEqual(
    new Set([file])
  );
  for (const answer of [
    () => new Response(null, { status: 500 }),
    () => Response.json({ files: [file] }),
    () => Response.json([file, '../private.mp3']),
  ])
    expect((await listing(answer)).available).toBeUndefined();
});

test('trims multiple trailing slashes and handles long repeated slash runs in linear time', async () => {
  const repeatedSlashes = '/'.repeat(200_000);
  const cases = [
    {
      recordingsUrl: 'https://example.test///',
      expectedPrefix: 'https://example.test/',
    },
    {
      recordingsUrl: '///',
      expectedPrefix: '/',
    },
    {
      recordingsUrl: `https://example.test${repeatedSlashes}`,
      expectedPrefix: 'https://example.test/',
    },
    {
      recordingsUrl: `https://example.test${repeatedSlashes}a`,
      expectedPrefix: `https://example.test${repeatedSlashes}a/`,
    },
  ];

  for (const { recordingsUrl, expectedPrefix } of cases) {
    const calls: string[] = [];
    const client = new TtsClient({
      recordingsUrl,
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
