import { useOptionalSoundsPreference } from '@pkgs/sounds-client-ts/solid';
import { createSignal } from 'solid-js';

export function useSoundsControlState() {
  const provided = useOptionalSoundsPreference();
  if (provided !== undefined) return provided;
  const [muted, setMuted] = createSignal(false);
  const [musicMuted, setMusicMuted] = createSignal(false);
  const [masterVolume, setMasterVolume] = createSignal(1);
  return {
    muted,
    musicMuted,
    masterVolume,
    setMuted,
    setMusicMuted,
    setMasterVolume,
  };
}
