import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { companionScript } from '@pkgs/tts-root-shared-ts/companion-script';
import { ttsCacheKey } from '@pkgs/tts-root-shared-ts/tts-cache-key';
import { DEFAULT_TTS_VOICE } from '@pkgs/tts-root-shared-ts/tts-voice';

export async function seedCompanionAudio(blob: ObjectStore) {
  for (const text of [
    companionScript.puzzle[0],
    companionScript.sequence[0],
    companionScript.solvedAfterRetry[0],
  ]) {
    const hash = await ttsCacheKey({
      text,
      providerId: 'elevenlabs',
      voice: DEFAULT_TTS_VOICE,
      format: 'mp3',
    });
    await blob.put(
      `shared/tts-audio/elevenlabs/${hash}.mp3`,
      new Uint8Array([255, 251, 144, 0]),
      'audio/mpeg'
    );
  }
}
