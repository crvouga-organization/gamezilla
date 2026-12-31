import { isRecordingHaptics } from '@platform/device-shared/haptics';
import type {
  MotionPreferencePort,
  MutableMotionPreferencePort,
} from '@platform/device-shared/motion-preference';
import { readPersistedSoundsOn } from '@platform/sounds-client/contexts';
import type {
  AudioPlaybackPort,
  AudioPlayerStatus,
} from '@platform/sounds-shared/ports';
import type { RecordingAudioPlaybackPort } from '@platform/sounds-shared/recording-audio-playback-port';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { TestDevicePorts } from '@product/app-root-client/test-device-ports';
import { TEST_DEVICE_PORTS_GLOBAL } from '@product/app-root-client/test-device-ports';
import type { HarnessDevice, SharedLink } from './harness';

const RECORDING_AUDIO_METHODS = [
  'players',
  'playedSources',
  'getSource',
  'failNextMatching',
  'failures',
] as const;

function hasMethods(value: object, names: readonly string[]): boolean {
  return names.every((name) => typeof Reflect.get(value, name) === 'function');
}

function isRecordingAudioPlaybackPort(
  port: AudioPlaybackPort
): port is AudioPlaybackPort & RecordingAudioPlaybackPort {
  return hasMethods(port, RECORDING_AUDIO_METHODS);
}

function recordingAudioOf(port: AudioPlaybackPort): RecordingAudioPlaybackPort {
  if (!isRecordingAudioPlaybackPort(port))
    throw new Error('The device audio does not record playback');
  return port;
}

function isMutableMotionPort(
  port: MotionPreferencePort
): port is MutableMotionPreferencePort {
  return hasMethods(port, ['setReduced']);
}

function mutableMotionOf(
  port: MotionPreferencePort
): MutableMotionPreferencePort {
  if (!isMutableMotionPort(port))
    throw new Error('The device motion preference cannot be set');
  return port;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isPlayerStatus(value: unknown): value is AudioPlayerStatus {
  return (
    isRecord(value) &&
    typeof value['playing'] === 'boolean' &&
    typeof value['isLoaded'] === 'boolean' &&
    typeof value['duration'] === 'number' &&
    typeof value['currentTime'] === 'number' &&
    typeof value['didJustFinish'] === 'boolean'
  );
}

function isAudioStateList(
  value: unknown
): value is readonly { source: unknown; status: AudioPlayerStatus }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry: unknown) =>
        isRecord(entry) && 'source' in entry && isPlayerStatus(entry['status'])
    )
  );
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

function isAbsent(value: unknown): value is undefined {
  return value === undefined;
}

const DEVICE_RESULT_CHECKS: {
  readonly [M in keyof TestDevicePorts]: (
    value: unknown
  ) => value is Awaited<ReturnType<TestDevicePorts[M]>>;
} = {
  clipboardWrites: isStringArray,
  hapticCalls: isStringArray,
  soundsOn: isBoolean,
  playedAudioSources: isUnknownArray,
  audioState: isAudioStateList,
  audioFailures: isNumber,
  failAudio: isAbsent,
  setReducedMotion: isAbsent,
};

type RecordingShareLink = NonNullable<ClientEnv['shareLink']> & {
  readonly shared: readonly SharedLink[];
};

function isRecordingShareLink(value: unknown): value is RecordingShareLink {
  return typeof value === 'function' && 'shared' in value;
}

export function giveShareSheet(env: ClientEnv): void {
  const shared: SharedLink[] = [];
  const shareLink: RecordingShareLink = Object.assign(
    (path: string, details?: { readonly text?: string | undefined }) => {
      shared.push({ path, text: details?.text });
      return Promise.resolve();
    },
    { shared }
  );
  if (!Reflect.set(env, 'shareLink', shareLink))
    throw new Error('The device cannot take a share sheet');
}

export function inProcessDevice(
  env: Pick<
    ClientEnv,
    'audio' | 'motion' | 'kv' | 'clipboard' | 'haptics' | 'shareLink'
  >
): HarnessDevice {
  const audio = () => recordingAudioOf(env.audio);
  return {
    sharedLinks: () =>
      Promise.resolve(
        isRecordingShareLink(env.shareLink) ? [...env.shareLink.shared] : []
      ),
    clipboardWrites: () => {
      if (
        !('writes' in env.clipboard) ||
        !Array.isArray(env.clipboard.writes) ||
        !env.clipboard.writes.every(
          (value: unknown) => typeof value === 'string'
        )
      )
        throw new Error(
          'The device clipboard does not retain completed writes'
        );
      return Promise.resolve([...env.clipboard.writes]);
    },
    hapticCalls: () => {
      if (!isRecordingHaptics(env.haptics) || !isStringArray(env.haptics.calls))
        throw new Error('The device haptics do not retain completed calls');
      return Promise.resolve([...env.haptics.calls]);
    },
    soundsOn: () => readPersistedSoundsOn(env.kv),
    playedAudioSources: () => Promise.resolve(audio().playedSources()),
    audioState: () => {
      const recording = audio();
      return Promise.resolve(
        recording.players().map((player) => ({
          source: recording.getSource(player),
          status: recording.getStatus(player),
        }))
      );
    },
    audioFailures: () => Promise.resolve(audio().failures()),
    failAudio: () => {
      audio().failNextMatching((source) => source === undefined);
      return Promise.resolve();
    },
    setReducedMotion: (reduced) => {
      mutableMotionOf(env.motion).setReduced(reduced);
      return Promise.resolve();
    },
  };
}

const DEVICE_PROBE_HOOK = '__testDevicePorts';

const ZERO_ARG_PROBE_SCRIPTS: Readonly<
  Record<Exclude<keyof TestDevicePorts, 'setReducedMotion'>, string>
> = {
  clipboardWrites:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'clipboardWrites()))()',
  hapticCalls:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'hapticCalls()))()',
  soundsOn:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'soundsOn()))()',
  playedAudioSources:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'playedAudioSources()))()',
  audioState:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'audioState()))()',
  audioFailures:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'audioFailures()))()',
  failAudio:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'failAudio()))()',
};

const SET_REDUCED_MOTION_SCRIPTS = {
  enabled:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'setReducedMotion(true)))()',
  disabled:
    '(async () => JSON.stringify(await globalThis.__testDevicePorts.' +
    'setReducedMotion(false)))()',
} as const;

function assertDeviceProbeHook(hook: string): void {
  if (hook !== DEVICE_PROBE_HOOK)
    throw new Error('The device probe scripts name a different hook');
}

function deviceProbeScript(
  method: keyof TestDevicePorts,
  arg: boolean | undefined
): string {
  assertDeviceProbeHook(TEST_DEVICE_PORTS_GLOBAL);
  if (method === 'setReducedMotion') {
    if (arg === undefined)
      throw new Error('The device motion probe needs a boolean');
    return arg
      ? SET_REDUCED_MOTION_SCRIPTS.enabled
      : SET_REDUCED_MOTION_SCRIPTS.disabled;
  }
  if (arg !== undefined)
    throw new Error('The device probe does not take an argument');
  return ZERO_ARG_PROBE_SCRIPTS[method];
}

export function webviewDevice(view: {
  evaluate(script: string): Promise<unknown>;
}): HarnessDevice {
  async function call<M extends keyof TestDevicePorts>(
    method: M,
    arg?: boolean
  ): Promise<Awaited<ReturnType<TestDevicePorts[M]>>> {
    const raw = await view.evaluate(deviceProbeScript(method, arg));
    const parsed: unknown =
      typeof raw === 'string' ? JSON.parse(raw) : undefined;
    const check = DEVICE_RESULT_CHECKS[method];
    if (!check(parsed))
      throw new Error(`The device answered ${method} with an unexpected value`);
    return parsed;
  }
  return {
    sharedLinks: () => Promise.resolve([]),
    clipboardWrites: () => call('clipboardWrites'),
    hapticCalls: () => call('hapticCalls'),
    soundsOn: () => call('soundsOn'),
    playedAudioSources: () => call('playedAudioSources'),
    audioState: () => call('audioState'),
    audioFailures: () => call('audioFailures'),
    failAudio: () => call('failAudio'),
    setReducedMotion: (reduced) => call('setReducedMotion', reduced),
  };
}
