import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { ObjectStorePrefix } from '@pkgs/object-store-root-shared-ts/prefixes';
import {
  ElevenLabsTtsProvider,
  type ElevenLabsTtsProviderOptions,
} from '@pkgs/tts-elevenlabs-shared-ts/elevenlabs-tts-provider';
import { synthesizeWithCache } from '@pkgs/tts-root-server-ts/tts-synthesize';
import { companionRecordings } from '@pkgs/tts-root-shared-ts/companion-script';
import type { TtsProvider } from '@pkgs/tts-root-shared-ts/tts-provider';
import { DEFAULT_TTS_VOICE } from '@pkgs/tts-root-shared-ts/tts-voice';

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
