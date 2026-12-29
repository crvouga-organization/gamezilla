import { afterEach, expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { ObjectStorePrefix } from '@platform/object-store-shared/prefixes';
import {
  type CompanionDownload,
  type CompanionGates,
  createCompanionDownload,
} from '@platform/tts-client/companion-download';
import { TTS_AUDIO_KEYS_KEY } from '@platform/tts-client/tts-audio-cache';
import { TtsClient } from '@platform/tts-client/tts-client';
import { companionRecordings } from '@platform/tts-shared/companion-script';
import { answerRecording, isRecordingsIndex } from './recordings-folder';

const total = companionRecordings().size;
const digest = spyOn(crypto.subtle, 'digest');
const spies: { mockRestore: () => void }[] = [];
afterEach(() => {
  digest.mockClear();
  for (const spy of spies.splice(0)) spy.mockRestore();
});

function launch(store: ObjectStoreImplInMemory, gates?: CompanionGates) {
  const requests: string[] = [];
  const reports: CompanionDownload[] = [];
  const client = new TtsClient({
    recordingsUrl: 'https://first-party.test/voice',
    objectStore: store,
    fetch: async (url) => {
      if (!isRecordingsIndex(url)) requests.push(String(url));
      return answerRecording(url);
    },
  });
  const companion = createCompanionDownload(
    async () => client,
    (value) => reports.push(value),
    gates
  );
  return {
    client,
    companion,
    requests,
    reports,
    async close() {
      await client.audioCache.settled();
      companion.dispose();
      client.dispose();
    },
  };
}

async function stocked() {
  const store = new ObjectStoreImplInMemory();
  const first = launch(store);
  await first.companion.refresh(true);
  expect(first.requests).toHaveLength(total);
  await first.companion.refresh(false);
  await first.close();
  digest.mockClear();
  return store;
}

function watch(store: ObjectStoreImplInMemory) {
  const list = spyOn(store, 'listKeys');
  const get = spyOn(store, 'get');
  const put = spyOn(store, 'put');
  spies.push(list, get, put);
  return () => ({
    lists: list.mock.calls.length,
    reads: get.mock.calls.length,
    writes: put.mock.calls.length,
    digests: digest.mock.calls.length,
  });
}

test('a launch finds every saved line from one listing without hashing or reading clips', async () => {
  const store = await stocked();
  const cost = watch(store);
  const app = launch(store);
  await app.companion.refresh(false);
  expect(app.companion.ready.size).toBe(total);
  expect(cost()).toEqual({ lists: 1, reads: 2, writes: 0, digests: 0 });
  expect(app.reports).toEqual([
    { saved: 0, total, busy: true },
    { saved: total, total, busy: false },
  ]);
  await app.close();
  expect(cost().writes).toBe(0);
});

test('a launch with nothing saved costs one listing and no failed lookups', async () => {
  const store = new ObjectStoreImplInMemory();
  const cost = watch(store);
  const app = launch(store);
  const lookup = spyOn(app.client, 'preloadRecording');
  await app.companion.refresh(false);
  expect(cost()).toEqual({ lists: 1, reads: 1, writes: 0, digests: 0 });
  expect(lookup).not.toHaveBeenCalled();
  expect(app.reports).toHaveLength(2);
  await app.close();
});

test('downloads report progress in groups and always report the end', async () => {
  const app = launch(new ObjectStoreImplInMemory());
  await app.companion.refresh(true);
  expect(app.reports.length).toBeLessThanOrEqual(3 + Math.ceil(total / 8));
  expect(app.reports.at(-1)).toEqual({ saved: total, total, busy: false });
  await app.close();
});

test('stored keys for another voice, or unreadable ones, are never matched', async () => {
  const store = await stocked();
  const name = `${ObjectStorePrefix.ttsAudio}${TTS_AUDIO_KEYS_KEY}`;
  const saved = present(await store.get(name), 'stored keys');
  const good = await new Response(saved.body).text();
  const [line] = companionRecordings();
  const wrong = 'f'.repeat(32);
  const cases = [
    '{broken',
    'null',
    JSON.stringify({ scope: 'another voice', keys: [[line, wrong]] }),
    good.replace(/"[0-9a-f]{32}"/g, '"not a key"'),
  ];
  for (const text of cases) {
    await store.put(name, new TextEncoder().encode(text), 'application/json');
    digest.mockClear();
    const app = launch(store);
    await app.companion.refresh(false);
    expect(digest).toHaveBeenCalledTimes(total);
    expect(app.companion.ready.size).toBe(total);
    await app.close();
    const rewritten = present(await store.get(name), 'rewritten keys');
    expect(await new Response(rewritten.body).text()).toBe(good);
  }
});

test('only new or reworded lines are hashed after a script change', async () => {
  const store = await stocked();
  const name = `${ObjectStorePrefix.ttsAudio}${TTS_AUDIO_KEYS_KEY}`;
  const saved = present(await store.get(name), 'stored keys');
  const stored = await new Response(saved.body).text();
  const [line] = companionRecordings();
  await store.put(
    name,
    new TextEncoder().encode(
      stored.replace(JSON.stringify(line), JSON.stringify('An older wording.'))
    ),
    'application/json'
  );
  const app = launch(store);
  await app.companion.refresh(false);
  expect(digest).toHaveBeenCalledTimes(1);
  expect(app.companion.ready.has('An older wording.')).toBe(false);
  expect(app.companion.ready.size).toBe(total);
  await app.close();
});

test('a clip truncated on the device refuses to play and is fetched again', async () => {
  const store = await stocked();
  const app = launch(store);
  await app.companion.refresh(false);
  const [text, open] = present([...app.companion.ready][0], 'saved line');
  const { hash } = await open();
  await store.put(
    `${ObjectStorePrefix.ttsAudio}${hash}`,
    new Uint8Array(1),
    'audio/mpeg'
  );
  await expect(open()).rejects.toThrow('unavailable');
  expect(app.companion.ready.has(text)).toBe(false);
  await app.companion.refresh(true);
  expect(app.requests).toHaveLength(1);
  expect(app.companion.ready.has(text)).toBe(true);
  await app.close();
});

async function turns() {
  for (let turn = 0; turn < 20; turn++)
    await new Promise<void>((resolve) => setImmediate(resolve));
}

test('the check waits for a quiet foreground unless a voice line is needed', async () => {
  const store = await stocked();
  const cost = watch(store);
  const { clock, timers } = createHarnessClock();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  try {
    const started = Promise.withResolvers<void>();
    const needed = Promise.withResolvers<void>();
    const app = launch(store, {
      started: () => started.promise,
      opened: () => needed.promise,
    });
    const refreshed = app.companion.refresh(false);
    clock.advance(1000);
    await turns();
    expect(cost().lists).toBe(0);
    foreground.hold();
    started.resolve();
    await turns();
    expect(cost().lists).toBe(0);
    const [line] = companionRecordings();
    const open = await app.companion.find(
      present(line, 'line'),
      new AbortController().signal
    );
    expect((await present(open, 'line found before the check')()).cached).toBe(
      true
    );
    needed.resolve();
    await refreshed;
    expect(app.companion.ready.size).toBe(total);
    await app.close();
  } finally {
    foreground.dispose();
  }
});

test('leaving while the check waits leaves no work behind', async () => {
  const store = await stocked();
  const cost = watch(store);
  const { clock, timers } = createHarnessClock();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  try {
    const app = launch(store, {
      started: () => Promise.resolve(),
      opened: () => new Promise(() => undefined),
    });
    const refreshed = app.companion.refresh(true);
    await turns();
    app.companion.dispose();
    await refreshed;
    clock.advance(5000);
    await turns();
    expect(cost()).toEqual({ lists: 0, reads: 0, writes: 0, digests: 0 });
    await app.close();
  } finally {
    foreground.dispose();
  }
});
