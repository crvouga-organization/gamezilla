// @io-wall-ok network clock

import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import { createWebAudioPlaybackPort } from '@pkgs/sounds-shared-ts/web-audio-playback-port';

export type StoryLiveAudioPort = AudioPlaybackPort & {
  readonly dispose: () => void;
};

export function createStoryLiveClock(): Clock {
  return {
    now: () => Date.now(),
  };
}

export function createStoryAudioPort(): StoryLiveAudioPort {
  const port = createWebAudioPlaybackPort({
    fetch: (url) => fetch(url),
    now: () => Date.now(),
    maxEffectVoices: 6,
  });
  return port;
}
