import { assert } from '@platform/assert-shared/singleton';
import { companionRecordings } from './companion-script';
import { isRecordingFile } from './recording-files';
import { ttsCacheKey } from './tts-cache-key';
import { DEFAULT_TTS_VOICE, ttsProviderIdForVoice } from './tts-voice';

export async function companionRecordingFiles(): Promise<readonly string[]> {
  const files = await Promise.all(
    [...companionRecordings()].map(async (text) => {
      const key = await ttsCacheKey({
        providerId: ttsProviderIdForVoice(DEFAULT_TTS_VOICE),
        voice: DEFAULT_TTS_VOICE,
        text,
        format: 'mp3',
      });
      return `${key}.mp3`;
    })
  );
  assert.ok(
    files.every(isRecordingFile),
    'every companion line must name a recording file'
  );
  return files.sort();
}
