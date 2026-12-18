// @io-wall-ok network clock
import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import { createWebAudioPlaybackPort } from '@pkgs/sounds-shared-ts/web-audio-playback-port';

export function createStoryAudioPort(): {
  readonly audio: AudioPlaybackPort;
  readonly now: () => number;
  readonly dispose: () => void;
} {
  const port = createWebAudioPlaybackPort({
    fetch: (url) => globalThis.fetch(url),
    now: () => Date.now(),
    maxEffectVoices: 6,
  });
  return {
    audio: port,
    now: () => Date.now(),
    dispose: () => port.dispose(),
  };
}
