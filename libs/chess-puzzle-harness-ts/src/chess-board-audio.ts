import type { ProductHarness } from '@libs/harness-ts/harness';
import type { InMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { chessBoardSoundNameForUrl } from '@pkgs/sounds-shared-ts/sound-evidence';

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
