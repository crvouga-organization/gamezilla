import type { ObjectStore } from '@platform/object-store-shared/interface';
import { companionScript } from '@platform/tts-shared/companion-script';
import { normalizeTextForTts } from '@platform/tts-shared/normalize-text-for-tts';
import { ttsCacheKey } from '@platform/tts-shared/tts-cache-key';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';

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
