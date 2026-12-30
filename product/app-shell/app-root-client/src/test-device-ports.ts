// @io-wall-ok build dynamic
import { deferredModule } from '@platform/async-shared/deferred';
import {
  controllableWebMotionPreference,
  type WebShareLink,
} from '@platform/device-client/wall-web-device';
import { wallWebMotionPreference } from '@platform/device-client/wall-web-motion-preference';
import {
  type ClipboardPort,
  recordClipboard,
} from '@platform/device-shared/clipboard';
import {
  type HapticsPort,
  noopHaptics,
  recordHaptics,
} from '@platform/device-shared/haptics';
import type { MutableMotionPreferencePort } from '@platform/device-shared/motion-preference';
import type { Kv } from '@platform/kv-shared/interface';
import type {
  AudioPlaybackPort,
  AudioPlayerStatus,
} from '@platform/sounds-shared/ports';
import { recordAudioPlayback } from '@platform/sounds-shared/recording-audio-playback-port';

export const TEST_DEVICE_PORTS_GLOBAL = '__testDevicePorts';

const SOUND_CONTEXTS = deferredModule(
  () => import('@platform/sounds-client/contexts')
);

export type TestDevicePorts = {
  readonly clipboardWrites: () => readonly string[];
  readonly hapticCalls: () => readonly string[];
  readonly soundsOn: () => Promise<boolean>;
  readonly playedAudioSources: () => readonly unknown[];
  readonly audioState: () => readonly {
    source: unknown;
    status: AudioPlayerStatus;
  }[];
  readonly audioFailures: () => number;
  readonly failAudio: () => void;
  readonly setReducedMotion: (reduced: boolean) => void;
};

export type WebDevicePortsArgs = {
  readonly audio: AudioPlaybackPort;
  readonly kv: Kv;
  readonly clipboard: ClipboardPort;
  readonly haptics?: HapticsPort | undefined;
  readonly webShareLink?: WebShareLink | undefined;
};

export function webDevicePorts(args: WebDevicePortsArgs) {
  const { audio, kv, clipboard, webShareLink } = args;
  const haptics = args.haptics ?? noopHaptics();
  if (import.meta.env.VITE_TEST_HOOKS !== '1')
    return {
      audio,
      motion: wallWebMotionPreference(),
      clipboard,
      haptics,
      ...(webShareLink !== undefined ? { shareLink: webShareLink } : {}),
    };
  const recording = recordAudioPlayback(audio);
  const copied = recordClipboard(clipboard);
  const recordedHaptics = recordHaptics(haptics);
  const motion: MutableMotionPreferencePort = controllableWebMotionPreference();
  const hook: TestDevicePorts = {
    clipboardWrites: () => [...copied.writes],
    hapticCalls: () => [...recordedHaptics.calls],
    soundsOn: () =>
      SOUND_CONTEXTS.load().then((m) => m.readPersistedSoundsOn(kv)),
    playedAudioSources: recording.playedSources,
    audioState: () =>
      recording.players().map((player) => ({
        source: recording.getSource(player),
        status: recording.getStatus(player),
      })),
    audioFailures: recording.failures,
    failAudio: () =>
      recording.failNextMatching((source) => source === undefined),
    setReducedMotion: motion.setReduced,
  };
  Reflect.set(globalThis, TEST_DEVICE_PORTS_GLOBAL, hook);
  return {
    audio: recording,
    motion,
    clipboard: copied,
    haptics: recordedHaptics,
  };
}
