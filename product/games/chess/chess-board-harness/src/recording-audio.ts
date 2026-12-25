import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerStatus,
} from '@platform/sounds-shared/ports';
import { chessBoardSoundNameForUrl } from '@platform/sounds-shared/sound-evidence';
import { type Accessor, createSignal } from 'solid-js';

const IDLE: AudioPlayerStatus = {
  playing: false,
  isLoaded: true,
  duration: 1,
  currentTime: 0,
  didJustFinish: false,
};

function soundName(source: unknown): string {
  return chessBoardSoundNameForUrl(source) ?? String(source);
}

export type RecordingAudio = {
  readonly port: AudioPlaybackPort;
  readonly played: Accessor<readonly string[]>;
  readonly clear: () => void;
};

export function createRecordingAudio(): RecordingAudio {
  const [played, setPlayed] = createSignal<readonly string[]>([]);
  const port: AudioPlaybackPort = {
    createPlayer(source) {
      let currentName = soundName(source);
      const player: AudioPlayerHandle = {
        volume: 1,
        play() {
          setPlayed((prev) => [...prev, currentName]);
        },
        pause: () => undefined,
        seekTo: () => Promise.resolve(),
        replace(next) {
          currentName = soundName(next);
        },
        remove: () => undefined,
      };
      return player;
    },
    getStatus() {
      return IDLE;
    },
    subscribeStatus(_player, listener) {
      listener(IDLE);
      return () => undefined;
    },
    setAudioModeAsync: () => Promise.resolve(),
  };
  return { port, played, clear: () => setPlayed([]) };
}
