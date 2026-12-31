// @io-wall-ok environment process
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  decodeReleasedAnswersIndex,
  releasedAnswerFile,
} from '@platform/sync-engine-results-shared/released-answer-files';
import { isRecordingFile } from '@platform/tts-shared/recording-files';
import { readCompanionRecordings } from '@product/companion-audio-server/read-companion-recordings';
import { retainedAssetStore } from '../src/retained-asset-store';
import { answersFromDatabase } from './release-answers';
import { type ReleaseFile, textFile } from './release-files';
import { requiredEnv, sharedDataStore } from './shared-data-store';

type Collection = 'answers' | 'voice';
const INDEX = 'index.json';

function contentIndex(
  collection: Collection,
  files: readonly ReleaseFile[],
  objects: readonly ReleaseFile[]
) {
  if (!objects.length || objects.some((file) => !file.bytes.length))
    throw new Error('Refusing to publish empty content');
  const names = new Set(objects.map((file) => file.name));
  if (collection === 'voice') {
    if (!objects.every((file) => isRecordingFile(file.name)))
      throw new Error('Invalid recording name');
    return textFile(INDEX, JSON.stringify([...names].sort()));
  }
  const index = files.find((file) => file.name === INDEX);
  if (!index) throw new Error('Missing answer index');
  const values = decodeReleasedAnswersIndex(
    new TextDecoder().decode(index.bytes)
  );
  const expected = new Set([...values.values()].map(releasedAnswerFile));
  if (
    names.size !== expected.size ||
    objects.some((file) => !expected.has(file.name))
  )
    throw new Error('Incomplete answer set');
  return index;
}

export async function publishContent(
  store: ObjectStore,
  collection: Collection,
  files: readonly ReleaseFile[]
) {
  const objects = files.filter((file) => file.name !== INDEX);
  const index = contentIndex(collection, files, objects);
  const destination = store.withPrefix(collection + '/');
  const prior = await destination.get(INDEX);
  const priorIndex = prior ? await new Response(prior.body).bytes() : null;
  const present = new Set(await destination.listKeys());
  const remaining = objects.values();
  async function upload() {
    for (const { name, bytes } of remaining) {
      if (!present.has(name))
        await destination.put(
          name,
          bytes,
          collection === 'voice' ? 'audio/mpeg' : 'application/json'
        );
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(objects.length, 16) }, upload)
  );
  if (
    priorIndex?.length === index.bytes.length &&
    priorIndex.every((byte, i) => byte === index.bytes[i])
  )
    return;
  await destination.put(
    INDEX,
    index.bytes,
    'application/json',
    prior?.etag ?? null
  );
}

if (import.meta.main) {
  const collection = process.argv[2];
  if (collection !== 'voice' && collection !== 'answers')
    throw new Error('Expected voice or answers');
  const http = createGlobalHttpClient();
  const store = await retainedAssetStore(
    process.env,
    http,
    5,
    'public-content'
  );
  if (!store) throw new Error('Missing public content store');
  const files =
    collection === 'voice'
      ? await readCompanionRecordings(sharedDataStore(http, 5))
      : await answersFromDatabase(requiredEnv('DATABASE_URL'));
  await publishContent(store, collection, files);
  process.stdout.write(
    'Published ' + collection + ' from ' + files.length + ' files\n'
  );
}
