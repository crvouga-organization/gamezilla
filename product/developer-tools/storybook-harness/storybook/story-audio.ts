// @io-wall-ok network clock

import type { Clock } from '@platform/clock-shared/types';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import { createWebAudioPlaybackPort } from '@platform/sounds-shared/web-audio-playback-port';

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
