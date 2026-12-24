// @io-wall-ok environment network process

import { wallClock } from '@platform/clock-shared/wall';
import { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';
import {
  type CompanionAudioNormalizer,
  generateCompanion,
} from '@product/companion-audio-server/generate-companion';
import { normalizeCompanionSpeech } from '@product/companion-audio-server/normalize-speech';
import { appObjectStoreRootPrefix } from '@product/infra-storage-shared/scope';
import { ensureFfmpeg } from '../src/ensure-ffmpeg';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function createCompanionNormalizer(
  resolveFfmpeg: () => string = ensureFfmpeg,
  normalize: typeof normalizeCompanionSpeech = normalizeCompanionSpeech
): CompanionAudioNormalizer {
  let ffmpegPath: string | undefined;
  return (bytes) => {
    ffmpegPath ??= resolveFfmpeg();
    return normalize(bytes, { ffmpegPath });
  };
}

if (import.meta.main) {
  const stopAt = process.argv
    .find((arg) => arg.startsWith('--stop-at='))
    ?.slice('--stop-at='.length);
  const stopAtMs = stopAt === undefined ? Infinity : Number(stopAt) * 1000;
  if (Number.isNaN(stopAtMs)) throw new Error(`Invalid --stop-at=${stopAt}`);

  const store = createS3ObjectStore({
    bucket: required('SHARED_DATA_BUCKET'),
    endpoint: required('SHARED_DATA_ENDPOINT'),
    region: required('SHARED_DATA_REGION'),
    accessKeyId: required('SHARED_DATA_ACCESS_KEY_ID'),
    secretAccessKey: required('SHARED_DATA_SECRET_ACCESS_KEY'),
    rootPrefix: appObjectStoreRootPrefix(),
    http: { fetch },
  });
  const result = await generateCompanion(
    store,
    () => required('ELEVEN_LABS_API_KEY'),
    fetch,
    {
      shouldStop: () => wallClock.now() >= stopAtMs,
      normalize: createCompanionNormalizer(),
    }
  );
  process.stdout.write(
    `Companion audio: generated ${result.generated} of ${result.total} lines.\n`
  );
  if (result.deferred > 0)
    process.stdout.write(
      `::warning::Companion audio: ${result.deferred} lines are left for the next release.\n`
    );
}
