import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  type CompanionDownload,
  createCompanionDownload,
} from '@pkgs/tts-root-client-ts/companion-download';
import { TTS_AUDIO_CACHE_LIMITS } from '@pkgs/tts-root-client-ts/tts-audio-cache';
import { TtsClient } from '@pkgs/tts-root-client-ts/tts-client';
import { companionRecordings } from '@pkgs/tts-root-shared-ts/companion-script';

test('the whole companion catalogue fits in the audio cache with room to spare', () => {
  expect(companionRecordings().size * 1.5).toBeLessThan(
    TTS_AUDIO_CACHE_LIMITS.maxEntries
  );
});

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

test('interrupted companion download reopens locally and repairs only missing cues on reconnect', async () => {
  const store = new ObjectStoreImplInMemory();
  const total = companionRecordings().size;
  const calls: string[] = [];
  let interrupted = true;
  function boot() {
    const client = new TtsClient({
      apiUrl: 'https://first-party.test',
      objectStore: store,
      fetch: (url) =>
        new Promise((resolve) => {
          calls.push(requestUrl(url));
          resolve(
            new Response(interrupted && calls.length === 1 ? 'x' : 'audio', {
              headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': '5' },
            })
          );
        }),
    });
    const reports: CompanionDownload[] = [];
    const download = createCompanionDownload(
      () => Promise.resolve(client),
      (value) => reports.push(value)
    );
    return { client, download, reports };
  }
  const first = boot();
  await first.download.refresh(true);
  expect(first.reports.at(-1)).toEqual({
    saved: total - 1,
    total,
    busy: false,
  });
  await first.client.audioCache.settled();
  first.download.dispose();
  first.client.dispose();
  const second = boot();
  await second.download.refresh(false);
  expect(second.download.ready.size).toBe(total - 1);
  for (const open of second.download.ready.values())
    expect((await open()).cached).toBe(true);
  expect(calls).toHaveLength(total);
  interrupted = false;
  await second.download.refresh(true);
  await second.download.refresh(true);
  expect(second.reports.at(-1)).toEqual({ saved: total, total, busy: false });
  expect(calls).toHaveLength(total + 1);
  expect(calls.at(-1)).toBe(calls[0]);
  await second.client.audioCache.settled();
  const [key] = second.client.audioCache.keys();
  if (!key) throw new Error('missing cached cue');
  await second.client.audioCache.store.delete(key);
  await second.download.refresh(false);
  expect(second.download.ready.size).toBe(total - 1);
  await second.download.refresh(true);
  expect(calls).toHaveLength(total + 2);
  expect(calls.at(-1)).toEndWith(key + '.mp3');
  second.download.dispose();
  second.client.dispose();
});

test('an empty local store needs one index request and no missing audio requests', async () => {
  const calls: string[] = [];
  const client = new TtsClient({
    apiUrl: 'http://localhost:5276',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: (url) =>
      new Promise((resolve) => {
        calls.push(requestUrl(url));
        resolve(Response.json([]));
      }),
  });
  const download = createCompanionDownload(
    () => Promise.resolve(client),
    () => undefined
  );
  await download.refresh(false);
  expect(calls).toEqual([]);
  await download.refresh(true);
  expect(calls).toEqual(['http://localhost:5276/api/tts/recordings']);
  expect(download.ready.size).toBe(0);
  download.dispose();
  client.dispose();
});
