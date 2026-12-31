import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState, useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import {
  booleanKvCodec,
  jsonKvCodec,
} from '@platform/kv-shared/kv-state-codec';
import { defineContext } from '@platform/solid-context-client/define-context';
import { recordAudioFailure } from '@platform/sounds-shared/audio-failure';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import type { SoundEngine } from '@platform/sounds-shared/sound-engine';
import { perceptualVolumeGain } from '@platform/sounds-shared/volume-curve';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  onCleanup,
  type ParentProps,
  untrack,
} from 'solid-js';

const AudioPlaybackContext = defineContext<AudioPlaybackPort>('AudioPlayback');

export type AudioPlaybackProviderProps = ParentProps<{
  readonly value: AudioPlaybackPort;
}>;

export const AudioPlaybackProvider: (
  props: AudioPlaybackProviderProps
) => JSX.Element = AudioPlaybackContext.Provider;

export function useAudioPlaybackPort(): AudioPlaybackPort {
  return AudioPlaybackContext.use();
}

export function useOptionalAudioPlaybackPort(): AudioPlaybackPort | undefined {
  return AudioPlaybackContext.useOptional();
}

const SOUNDS_MUTED_ROW_KEY = asKeyword('ui.prefs/sounds-muted');
const INTERFACE_MUTED_ROW_KEY = asKeyword('ui.prefs/interface-muted');
const EFFECTS_MUTED_ROW_KEY = asKeyword('ui.prefs/effects-muted');
const MUSIC_MUTED_ROW_KEY = asKeyword('ui.prefs/music-muted');
const SPEECH_MUTED_ROW_KEY = asKeyword('ui.prefs/speech-muted');
const LEGACY_AVATAR_MUTED_KEY = asKeyword('ui/speaking-avatar-muted');
const LEGACY_AVATAR_CODEC = booleanKvCodec(asKeyword('ui/value'));
const SOUNDS_VALUE_ATTR = asKeyword('ui.prefs/value');
const SOUNDS_MUTED_CODEC = booleanKvCodec(SOUNDS_VALUE_ATTR);

export async function readPersistedSoundsOn(
  kv: Pick<Kv, 'get'>
): Promise<boolean> {
  const record = await kv.get(SOUNDS_MUTED_ROW_KEY);
  return !(record === null
    ? false
    : (SOUNDS_MUTED_CODEC.decode(record) ?? false));
}

const SOUNDS_VOLUME_ROW_KEY = asKeyword('ui.prefs/sounds-master-volume');
const INTERFACE_VOLUME_ROW_KEY = asKeyword('ui.prefs/sounds-interface-volume');
const EFFECTS_VOLUME_ROW_KEY = asKeyword('ui.prefs/sounds-effects-volume');
const AMBIENCE_VOLUME_ROW_KEY = asKeyword('ui.prefs/sounds-ambience-volume');
const SPEECH_VOLUME_ROW_KEY = asKeyword('ui.prefs/sounds-speech-volume');
const SOUNDS_VOLUME_CODEC = jsonKvCodec<number>(
  SOUNDS_VALUE_ATTR,
  (value): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
);

export type SoundsPreference = {
  readonly muted: Accessor<boolean>;
  readonly interfaceMuted: Accessor<boolean>;
  readonly effectsMuted: Accessor<boolean>;
  readonly musicMuted: Accessor<boolean>;
  readonly speechMuted: Accessor<boolean>;
  readonly speechReady: Accessor<boolean>;
  readonly masterVolume: Accessor<number>;
  readonly interfaceVolume: Accessor<number>;
  readonly effectsVolume: Accessor<number>;
  readonly ambienceVolume: Accessor<number>;
  readonly speechVolume: Accessor<number>;
  readonly setMuted: (next: boolean | ((prev: boolean) => boolean)) => void;
  readonly setInterfaceMuted: (
    next: boolean | ((prev: boolean) => boolean)
  ) => void;
  readonly setEffectsMuted: (
    next: boolean | ((prev: boolean) => boolean)
  ) => void;
  readonly setMusicMuted: (
    next: boolean | ((prev: boolean) => boolean)
  ) => void;
  readonly setSpeechMuted: (
    next: boolean | ((prev: boolean) => boolean)
  ) => void;
  readonly setMasterVolume: (next: number | ((prev: number) => number)) => void;
  readonly setInterfaceVolume: (
    next: number | ((prev: number) => number)
  ) => void;
  readonly setEffectsVolume: (
    next: number | ((prev: number) => number)
  ) => void;
  readonly setAmbienceVolume: (
    next: number | ((prev: number) => number)
  ) => void;
  readonly setSpeechVolume: (next: number | ((prev: number) => number)) => void;
};

const SoundsPreferenceContext =
  defineContext<SoundsPreference>('SoundsPreference');

export function speechPlaybackGain(prefs: SoundsPreference): number {
  if (prefs.muted() || prefs.speechMuted()) return 0;
  return (
    perceptualVolumeGain(prefs.masterVolume()) *
    perceptualVolumeGain(prefs.speechVolume())
  );
}

async function readAndMigrateSpeechMute(tx: Kv): Promise<boolean> {
  const current = await tx.get(SPEECH_MUTED_ROW_KEY);
  const muted = current !== null && SOUNDS_MUTED_CODEC.decode(current) === true;
  const legacy = await tx.get(LEGACY_AVATAR_MUTED_KEY);
  if (!legacy) return muted;
  const portraitMuted = LEGACY_AVATAR_CODEC.decode(legacy) === true;
  if (!muted && portraitMuted) {
    await tx.put(SPEECH_MUTED_ROW_KEY, SOUNDS_MUTED_CODEC.encode(true));
  }
  await tx.zap(LEGACY_AVATAR_MUTED_KEY);
  return muted || portraitMuted;
}

function savedSpeechMute(kv: Kv): boolean | undefined {
  try {
    if (kv.peek?.(LEGACY_AVATAR_MUTED_KEY) !== null) return undefined;
    const saved = kv.peek(SPEECH_MUTED_ROW_KEY);
    if (saved === undefined) return undefined;
    return saved !== null && SOUNDS_MUTED_CODEC.decode(saved) === true;
  } catch {
    return undefined;
  }
}

function createSpeechMute(hydrated: () => void) {
  const kv = useKvOptional();
  const saved = kv && savedSpeechMute(kv);
  const [speechMuted, setMuted] = createSignal(saved ?? false);
  let edited = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  if (kv && saved === undefined) {
    void kv
      .tx(readAndMigrateSpeechMute)
      .catch((error: unknown) => {
        recordAudioFailure('load speech mute', error);
        return true;
      })
      .then((muted) => {
        if (disposed) return;
        if (!edited) setMuted(muted);
        hydrated();
      });
  } else {
    queueMicrotask(hydrated);
  }
  const setSpeechMuted: SoundsPreference['setSpeechMuted'] = (next) => {
    edited = true;
    const value = setMuted(next);
    void kv
      ?.put(SPEECH_MUTED_ROW_KEY, SOUNDS_MUTED_CODEC.encode(value))
      .catch((error: unknown) => recordAudioFailure('save speech mute', error));
  };
  return { speechMuted, setSpeechMuted };
}

function createMutedPref(
  key: ReturnType<typeof asKeyword>,
  onHydrated?: () => void
) {
  return createKvState<boolean>({
    key,
    default: false,
    codec: SOUNDS_MUTED_CODEC,
    ...(onHydrated ? { onHydrated } : {}),
  });
}

function createVolumePref(
  key: ReturnType<typeof asKeyword>,
  onHydrated?: () => void
) {
  return createKvState<number>({
    key,
    default: 1,
    codec: SOUNDS_VOLUME_CODEC,
    ...(onHydrated ? { onHydrated } : {}),
  });
}

function createSpeechSettings() {
  const [speechReady, setReady] = createSignal(useKvOptional() === undefined);
  let pending = 0;
  const wait = () => {
    pending++;
    return () => {
      if (--pending === 0) setReady(true);
    };
  };
  const [muted, setMuted] = createMutedPref(SOUNDS_MUTED_ROW_KEY, wait());
  const [masterVolume, setMasterVolume] = createVolumePref(
    SOUNDS_VOLUME_ROW_KEY,
    wait()
  );
  const [speechVolume, setSpeechVolume] = createVolumePref(
    SPEECH_VOLUME_ROW_KEY,
    wait()
  );
  return {
    muted,
    setMuted,
    masterVolume,
    setMasterVolume,
    speechVolume,
    setSpeechVolume,
    speechReady,
    ...createSpeechMute(wait()),
  };
}

function createDeviceSoundPreferences(): SoundsPreference {
  const speech = createSpeechSettings();
  const [interfaceMuted, setInterfaceMuted] = createMutedPref(
    INTERFACE_MUTED_ROW_KEY
  );
  const [effectsMuted, setEffectsMuted] = createMutedPref(
    EFFECTS_MUTED_ROW_KEY
  );
  const [musicMuted, setMusicMuted] = createMutedPref(MUSIC_MUTED_ROW_KEY);
  const [interfaceVolume, setInterfaceVolume] = createVolumePref(
    INTERFACE_VOLUME_ROW_KEY
  );
  const [effectsVolume, setEffectsVolume] = createVolumePref(
    EFFECTS_VOLUME_ROW_KEY
  );
  const [ambienceVolume, setAmbienceVolume] = createVolumePref(
    AMBIENCE_VOLUME_ROW_KEY
  );
  return {
    ...speech,
    interfaceMuted,
    effectsMuted,
    musicMuted,
    interfaceVolume,
    effectsVolume,
    ambienceVolume,
    setInterfaceMuted,
    setEffectsMuted,
    setMusicMuted,
    setInterfaceVolume,
    setEffectsVolume,
    setAmbienceVolume,
  };
}

export function SoundsPreferenceProvider(
  props: ParentProps<{ readonly value?: SoundsPreference }>
): JSX.Element {
  const value = untrack(() => props.value) ?? createDeviceSoundPreferences();
  return (
    <SoundsPreferenceContext.Provider value={value}>
      {props.children}
    </SoundsPreferenceContext.Provider>
  );
}

export function useSoundsPreference(): SoundsPreference {
  return SoundsPreferenceContext.use();
}

export function useOptionalSoundsPreference(): SoundsPreference | undefined {
  return SoundsPreferenceContext.useOptional();
}

export const SoundEngineContext =
  defineContext<Accessor<SoundEngine>>('SoundEngine');

export function useOptionalSoundEngine(): Accessor<SoundEngine> | undefined {
  return SoundEngineContext.useOptional();
}
