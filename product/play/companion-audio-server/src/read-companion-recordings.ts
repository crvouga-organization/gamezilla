import { assert } from '@platform/assert-shared/singleton';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ObjectStorePrefix } from '@platform/object-store-shared/prefixes';
import { companionRecordingFiles } from '@platform/tts-shared/companion-recording-files';

const RECORDINGS_PREFIX = `${ObjectStorePrefix.ttsAudio}elevenlabs/`;
const READS_AT_ONCE = 32;

export type CompanionRecordingFile = {
  readonly name: string;
  readonly bytes: Uint8Array;
};

export async function readCompanionRecordings(
  store: Pick<ObjectStore, 'get' | 'listKeys'>
): Promise<readonly CompanionRecordingFile[]> {
  const stored = new Set(await store.listKeys(RECORDINGS_PREFIX));
  const names = (await companionRecordingFiles()).filter((name) =>
    stored.has(RECORDINGS_PREFIX + name)
  );
  const files: CompanionRecordingFile[] = [];
  const remaining = names.values();
  async function readNext(): Promise<void> {
    for (const name of remaining) {
      const recording = await store.get(RECORDINGS_PREFIX + name);
      if (recording === null)
        throw new Error(`Companion recording disappeared: ${name}`);
      const bytes = await new Response(recording.body).bytes();
      if (bytes.length === 0)
        throw new Error(`Companion recording is empty: ${name}`);
      files.push({ name, bytes });
    }
  }
  await Promise.all(Array.from({ length: READS_AT_ONCE }, readNext));
  assert.equals(
    files.length,
    names.length,
    'every stored companion recording must be read'
  );
  return files.sort((a, b) => (a.name < b.name ? -1 : 1));
}
