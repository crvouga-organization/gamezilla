import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { TtsClient } from '@platform/tts-client/tts-client';
import { ttsCacheKey } from '@platform/tts-shared/tts-cache-key';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';
import { publicContent } from '../src/public-content';
import { publishContent } from './publish-content';

test('a new device plays a line using only independently published recordings', async () => {
  const line = {
    text: 'Nice find.',
    voice: DEFAULT_TTS_VOICE,
    format: 'mp3',
  } as const;
  const hash = await ttsCacheKey({ ...line, providerId: 'elevenlabs' });
  const name = `${hash}.mp3`;
  const store = new ObjectStoreImplInMemory();
  await publishContent(store, 'voice', [
    { name, bytes: new Uint8Array([255, 251, 144, 0]) },
  ]);
  const requests: string[] = [];
  const client = new TtsClient({
    recordingsUrl: 'https://www.example.test/voice',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      const path = new URL(String(url)).pathname;
      requests.push(path);
      return publicContent(new Request(String(url)), async () => store);
    },
  });
  const available = await client.availableRecordings(
    new AbortController().signal
  );
  const open = await client.preloadRecording({ ...line, available });
  expect((await open()).hash).toBe(hash);
  await expect(
    client.preloadRecording({ ...line, text: 'Not recorded.', available })
  ).rejects.toThrow('not downloaded');
  expect(requests).toEqual(['/voice/index.json', `/voice/${name}`]);
  client.dispose();
});
