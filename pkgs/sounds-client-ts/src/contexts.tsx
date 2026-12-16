import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import {
  booleanKvCodec,
  jsonKvCodec,
} from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import type { SoundEngine } from '@pkgs/sounds-shared-ts/sound-engine';
import type { JSX } from '@solidjs/web';
import type { Accessor, ParentProps } from 'solid-js';

export const AudioPlaybackContext =
  defineContext<AudioPlaybackPort>('AudioPlayback');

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

function createMutedPref(key: ReturnType<typeof asKeyword>) {
  return createKvState<boolean>({
    key,
    default: false,
    codec: SOUNDS_MUTED_CODEC,
  });
}

function createVolumePref(key: ReturnType<typeof asKeyword>) {
  return createKvState<number>({
    key,
    default: 1,
    codec: SOUNDS_VOLUME_CODEC,
  });
}

export function SoundsPreferenceProvider(props: ParentProps): JSX.Element {
  const [muted, setMuted] = createMutedPref(SOUNDS_MUTED_ROW_KEY);
  const [interfaceMuted, setInterfaceMuted] = createMutedPref(
    INTERFACE_MUTED_ROW_KEY
  );
  const [effectsMuted, setEffectsMuted] = createMutedPref(
    EFFECTS_MUTED_ROW_KEY
  );
  const [musicMuted, setMusicMuted] = createMutedPref(MUSIC_MUTED_ROW_KEY);
  const [speechMuted, setSpeechMuted] = createMutedPref(SPEECH_MUTED_ROW_KEY);
  const [masterVolume, setMasterVolume] = createVolumePref(
    SOUNDS_VOLUME_ROW_KEY
  );
  const [interfaceVolume, setInterfaceVolume] = createVolumePref(
    INTERFACE_VOLUME_ROW_KEY
  );
  const [effectsVolume, setEffectsVolume] = createVolumePref(
    EFFECTS_VOLUME_ROW_KEY
  );
  const [ambienceVolume, setAmbienceVolume] = createVolumePref(
    AMBIENCE_VOLUME_ROW_KEY
  );
  const [speechVolume, setSpeechVolume] = createVolumePref(
    SPEECH_VOLUME_ROW_KEY
  );
  const value: SoundsPreference = {
    muted,
    interfaceMuted,
    effectsMuted,
    musicMuted,
    speechMuted,
    masterVolume,
    interfaceVolume,
    effectsVolume,
    ambienceVolume,
    speechVolume,
    setMuted,
    setInterfaceMuted,
    setEffectsMuted,
    setMusicMuted,
    setSpeechMuted,
    setMasterVolume,
    setInterfaceVolume,
    setEffectsVolume,
    setAmbienceVolume,
    setSpeechVolume,
  };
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
