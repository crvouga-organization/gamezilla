import {
  type SoundsPreference,
  SoundsPreferenceProvider,
  speechPlaybackGain,
  useOptionalSoundsPreference,
  useSoundsPreference,
} from '@platform/sounds-client/contexts';
import { CompanionSoundProvider } from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';
import { createSignal, type ParentProps, Show } from 'solid-js';

function CompanionSound(props: ParentProps): JSX.Element {
  const prefs = useSoundsPreference();
  const preference = {
    muted: prefs.speechMuted,
    setMuted: prefs.setSpeechMuted,
    silenced: () => speechPlaybackGain(prefs) === 0,
    ready: prefs.speechReady,
  };
  return (
    <CompanionSoundProvider value={preference}>
      {props.children}
    </CompanionSoundProvider>
  );
}

/** Shares speech controls with companion descendants, reusing the parent sound preferences when available. */
export function SoundPreferenceLayer(props: ParentProps): JSX.Element {
  const existing = useOptionalSoundsPreference();
  return (
    <Show
      when={existing === undefined}
      fallback={<CompanionSound>{props.children}</CompanionSound>}
    >
      <SoundsPreferenceProvider>
        <CompanionSound>{props.children}</CompanionSound>
      </SoundsPreferenceProvider>
    </Show>
  );
}

export function useSoundsControlState(): SoundsPreference {
  const provided = useOptionalSoundsPreference();
  if (provided !== undefined) return provided;
  const [muted, setMuted] = createSignal(false);
  const [interfaceMuted, setInterfaceMuted] = createSignal(false);
  const [effectsMuted, setEffectsMuted] = createSignal(false);
  const [musicMuted, setMusicMuted] = createSignal(false);
  const [speechMuted, setSpeechMuted] = createSignal(false);
  const [masterVolume, setMasterVolume] = createSignal(1);
  const [interfaceVolume, setInterfaceVolume] = createSignal(1);
  const [effectsVolume, setEffectsVolume] = createSignal(1);
  const [ambienceVolume, setAmbienceVolume] = createSignal(1);
  const [speechVolume, setSpeechVolume] = createSignal(1);
  return {
    muted,
    interfaceMuted,
    effectsMuted,
    musicMuted,
    speechMuted,
    speechReady: () => true,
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
}
