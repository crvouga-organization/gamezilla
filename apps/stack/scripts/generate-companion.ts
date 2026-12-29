// @io-wall-ok network process

import { wallClock } from '@platform/clock-shared/wall';
import {
  type CompanionAudioNormalizer,
  generateCompanion,
} from '@product/companion-audio-server/generate-companion';
import { normalizeCompanionSpeech } from '@product/companion-audio-server/normalize-speech';
import { ensureFfmpeg } from '../src/ensure-ffmpeg';
import { requiredEnv, sharedDataStore } from './shared-data-store';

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

  const store = sharedDataStore({ fetch });
  const result = await generateCompanion(
    store,
    () => requiredEnv('ELEVEN_LABS_API_KEY'),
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
