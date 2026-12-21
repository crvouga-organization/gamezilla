import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { companionScript } from '@pkgs/tts-root-shared-ts/companion-script';
import { normalizeTextForTts } from '@pkgs/tts-root-shared-ts/normalize-text-for-tts';
import { ttsCacheKey } from '@pkgs/tts-root-shared-ts/tts-cache-key';
import { DEFAULT_TTS_VOICE } from '@pkgs/tts-root-shared-ts/tts-voice';

export async function seedCompanionAudio(blob: ObjectStore) {
  const lines = [
    ...companionScript.chessMateWin,
    ...companionScript.chessSolved,
    ...companionScript.puzzle,
    ...companionScript.sequence,
    ...companionScript.solvedAfterRetry,
  ];
  for (const raw of lines) {
    const text = normalizeTextForTts(raw);
    const hash = await ttsCacheKey({
      text,
      providerId: 'elevenlabs',
      voice: DEFAULT_TTS_VOICE,
      format: 'mp3',
    });
    await blob.put(
      `shared/tts-audio/elevenlabs/${hash}.mp3`,
      Uint8Array.from([255, 251, 144, 0]),
      'audio/mpeg'
    );
  }
}
