import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  type CompanionDownload,
  createCompanionDownload,
} from '@platform/tts-client/companion-download';
import { TTS_AUDIO_CACHE_LIMITS } from '@platform/tts-client/tts-audio-cache';
import { TtsClient } from '@platform/tts-client/tts-client';
import { companionRecordings } from '@platform/tts-shared/companion-script';
import { answerRecording, isRecordingsIndex } from './recordings-folder';

test('the whole companion catalogue fits in the audio cache with room to spare', () => {
  expect(companionRecordings().size * 1.5).toBeLessThan(
    TTS_AUDIO_CACHE_LIMITS.maxEntries
  );
});

test('interrupted companion download reopens locally and repairs only missing cues on reconnect', async () => {
  const store = new ObjectStoreImplInMemory();
  const total = companionRecordings().size;
  const calls: string[] = [];
  let interrupted = true;
  function boot() {
    const client = new TtsClient({
      recordingsUrl: 'https://first-party.test/voice',
      objectStore: store,
      fetch: async (url) => {
        if (isRecordingsIndex(url)) return answerRecording(url);
        calls.push(String(url));
        return new Response(interrupted && calls.length === 1 ? 'x' : 'audio', {
          headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': '5' },
        });
      },
    });
    const reports: CompanionDownload[] = [];
    const download = createCompanionDownload(
      async () => client,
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

test('an empty folder needs one list request and no missing audio requests', async () => {
  const calls: string[] = [];
  const client = new TtsClient({
    recordingsUrl: 'https://first-party.test/voice',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      calls.push(String(url));
      return Response.json([]);
    },
  });
  const download = createCompanionDownload(
    async () => client,
    () => undefined
  );
  await download.refresh(false);
  expect(calls).toEqual([]);
  await download.refresh(true);
  expect(calls).toEqual(['https://first-party.test/voice/index.json']);
  expect(download.ready.size).toBe(0);
  download.dispose();
  client.dispose();
});

test('without a readable list nothing is downloaded, and the next try asks again', async () => {
  const calls: string[] = [];
  let listed = false;
  const client = new TtsClient({
    recordingsUrl: 'https://first-party.test/voice',
    objectStore: new ObjectStoreImplInMemory(),
    fetch: async (url) => {
      calls.push(String(url));
      if (!listed && isRecordingsIndex(url)) throw new Error('offline');
      return answerRecording(url);
    },
  });
  const download = createCompanionDownload(
    async () => client,
    () => undefined
  );
  await download.refresh(true);
  expect(calls).toEqual(['https://first-party.test/voice/index.json']);
  expect(download.ready.size).toBe(0);
  listed = true;
  await download.refresh(true);
  expect(download.ready.size).toBe(companionRecordings().size);
  expect(calls).toHaveLength(2 + companionRecordings().size);
  download.dispose();
  client.dispose();
});
