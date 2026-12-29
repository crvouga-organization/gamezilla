import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { TtsClient } from '@platform/tts-client/tts-client';
import { ttsCacheKey } from '@platform/tts-shared/tts-cache-key';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';
import { installReleaseVoice } from './release-voice';

const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0)) removeTree(directory);
});

function releaseFolder(): string {
  const directory = mkdtempSync(join(tmpdir(), 'release-voice-'));
  scratch.push(directory);
  return directory;
}

test('a new device plays a line using only the files a release carries', async () => {
  const line = {
    text: 'Nice find.',
    voice: DEFAULT_TTS_VOICE,
    format: 'mp3',
  } as const;
  const hash = await ttsCacheKey({ ...line, providerId: 'elevenlabs' });
  const name = `${hash}.mp3`;
  const dist = releaseFolder();
  const files = installReleaseVoice(
    [{ name, bytes: new Uint8Array([255, 251, 144, 0]) }],
    dist
  );
  expect(files.map((file) => file.path)).toEqual([
    `voice/${name}`,
    'voice/index.json',
  ]);
  for (const file of files)
    expect(file.sha256).toBe(
      artifactDigest(readFileSync(join(dist, file.path)))
    );
  const requests: string[] = [];
  const client = new TtsClient({
    recordingsUrl: 'https://www.example.test/voice',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      const path = new URL(String(url)).pathname;
      requests.push(path);
      return new Response(readFileSync(join(dist, path)), {
        headers: { 'Content-Type': 'audio/mpeg' },
      });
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

test('a recording is never written over a file the build made', () => {
  const dist = releaseFolder();
  writeFileSync(join(dist, 'voice'), 'built file');
  expect(() => installReleaseVoice([], dist)).toThrow();
});
