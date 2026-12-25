import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ObjectStorePrefix } from '@platform/object-store-shared/prefixes';
import {
  ElevenLabsTtsProvider,
  type ElevenLabsTtsProviderOptions,
} from '@platform/tts-elevenlabs-shared/elevenlabs-tts-provider';
import { synthesizeWithCache } from '@platform/tts-server/tts-synthesize';
import { companionRecordings } from '@platform/tts-shared/companion-script';
import type { TtsProvider } from '@platform/tts-shared/tts-provider';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';

export type CompanionAudioNormalizer = (
  bytes: Uint8Array
) => Promise<Uint8Array>;

export type GenerateCompanionOptions = {
  readonly shouldStop?: () => boolean;
  readonly normalize?: CompanionAudioNormalizer;
};

export async function generateCompanion(
  store: ObjectStore,
  apiKey: () => string,
  fetch: ElevenLabsTtsProviderOptions['fetch'],
  options?: (() => boolean) | GenerateCompanionOptions
) {
  const shouldStop =
    typeof options === 'function'
      ? options
      : (options?.shouldStop ?? (() => false));
  const normalize =
    typeof options === 'function' ? undefined : options?.normalize;
  const objectStore = store.withPrefix(ObjectStorePrefix.ttsAudio);
  const provider: TtsProvider = {
    id: 'elevenlabs',
    synthesize: async (input) => {
      const synthesized = await new ElevenLabsTtsProvider({
        apiKey: apiKey(),
        fetch,
      }).synthesize(input);
      if (!normalize) return synthesized;
      return {
        ...synthesized,
        bytes: await normalize(synthesized.bytes),
      };
    },
  };
  const lines = companionRecordings();
  let generated = 0;
  let checked = 0;
  const remaining = lines.values();
  async function generateNext() {
    for (const text of remaining) {
      if (shouldStop()) return;
      const result = await synthesizeWithCache(
        { objectStore, provider },
        {
          text,
          voice: DEFAULT_TTS_VOICE,
          format: 'mp3',
        }
      );
      checked++;
      if (!result.cached) generated++;
    }
  }
  await Promise.all([generateNext(), generateNext()]);
  return { generated, deferred: lines.size - checked, total: lines.size };
}
