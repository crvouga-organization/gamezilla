import {
  type SoundsPreference,
  useOptionalSoundsPreference,
} from '@platform/sounds-client/contexts';
import { createSignal } from 'solid-js';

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
