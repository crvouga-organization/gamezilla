import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { companionRecordings } from '@platform/tts-shared/companion-script';
import { isRecordingFile } from '@platform/tts-shared/recording-files';
import { generateCompanion } from '@product/companion-audio-server/generate-companion';
import { readCompanionRecordings } from '@product/companion-audio-server/read-companion-recordings';

const FOLDER = 'tts-audio/elevenlabs/';

async function generated() {
  const store = new ObjectStoreImplInMemory();
  await generateCompanion(
    store,
    () => 'fixture',
    async () =>
      new Response(new Uint8Array([255, 251, 144, 0]), {
        headers: { 'Content-Type': 'audio/mpeg' },
      })
  );
  return store;
}

test('a release carries every generated line once and nothing the script dropped', async () => {
  const store = await generated();
  await store.put(
    `${FOLDER}${'f'.repeat(32)}.mp3`,
    new Uint8Array([1]),
    'audio/mpeg'
  );
  const recordings = await readCompanionRecordings(store);
  const names = recordings.map((recording) => recording.name);
  expect(names).toHaveLength(companionRecordings().size);
  expect(new Set(names).size).toBe(names.length);
  expect(names.every(isRecordingFile)).toBe(true);
  expect(names).toEqual([...names].sort());
  expect(names).not.toContain(`${'f'.repeat(32)}.mp3`);
  for (const { bytes } of recordings)
    expect(bytes).toEqual(new Uint8Array([255, 251, 144, 0]));
});

test('a line that is not generated yet waits for a later release', async () => {
  const store = await generated();
  const missing = present((await store.listKeys(FOLDER))[0], 'recording');
  await store.delete(missing);
  const names = (await readCompanionRecordings(store)).map(({ name }) => name);
  expect(names).toHaveLength(companionRecordings().size - 1);
  expect(names).not.toContain(missing.slice(FOLDER.length));
});

test('a damaged recording stops the release instead of shipping silence', async () => {
  const store = await generated();
  const damaged = present((await store.listKeys(FOLDER))[0], 'recording');
  await store.put(damaged, new Uint8Array(), 'audio/mpeg');
  await expect(readCompanionRecordings(store)).rejects.toThrow('is empty');
});
