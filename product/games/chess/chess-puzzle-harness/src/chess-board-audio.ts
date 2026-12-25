import type { InMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { chessBoardSoundNameForUrl } from '@platform/sounds-shared/sound-evidence';
import type { ProductHarness } from '@product/test-world-harness/harness';

function isRecordingPlaybackPort(
  audio: unknown
): audio is InMemoryAudioPlaybackPort {
  return (
    typeof audio === 'object' &&
    audio !== null &&
    'playedSources' in audio &&
    typeof audio.playedSources === 'function'
  );
}

export async function readPuzzleBoardSounds(
  s: ProductHarness,
  actorId: string
): Promise<readonly string[]> {
  const actor = s.actors.get(actorId);
  let played: readonly unknown[];
  if (actor !== undefined) {
    played = await actor.device.playedAudioSources();
  } else {
    const env = await s.harness.client(actorId);
    const audio: unknown = env.audio;
    if (!isRecordingPlaybackPort(audio))
      throw new Error(
        'Consumer sound proof requires a recording playback port'
      );
    played = audio.playedSources();
  }
  return played.flatMap((source) => {
    const name = chessBoardSoundNameForUrl(source);
    return name === undefined ? [] : [name];
  });
}
