import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type MasterSettings,
  MasterSoundSettings,
} from '@platform/sounds-client/master-settings';
import type { JSX } from '@solidjs/web';
import { onCleanup, type ParentProps } from 'solid-js';
import { useBoardChoice } from './use-board-choice';

const VOLUME_STEPS = 100;
const SLIDER_IDLE_MS = 250;
const levels = Array.from({ length: VOLUME_STEPS + 1 }, (_, i) => String(i));

function useSyncedSound(sound: MasterSettings): MasterSettings {
  const timers = useTimers();
  const [mute, saveMute] = useBoardChoice<string>(
    'sound:muted',
    ['on', 'off'],
    () => '',
    () => undefined
  );
  const [volume, saveVolume] = useBoardChoice(
    'sound:volume',
    levels,
    () => '',
    () => undefined
  );
  let timer: unknown;
  onCleanup(() => {
    if (timer !== undefined) timers.clearTimeout(timer);
  });
  createSteadyEffect(mute, (value) => {
    if (value) sound.setMuted(value === 'on');
  });
  createSteadyEffect(volume, (value) => {
    if (value && timer === undefined)
      sound.setMasterVolume(Number(value) / VOLUME_STEPS);
  });
  return {
    ...sound,
    setMuted(next) {
      const muted = typeof next === 'function' ? next(sound.muted()) : next;
      sound.setMuted(muted);
      saveMute(muted ? 'on' : 'off');
    },
    setMasterVolume(next) {
      const level =
        typeof next === 'function' ? next(sound.masterVolume()) : next;
      sound.setMasterVolume(level);
      if (timer !== undefined) timers.clearTimeout(timer);
      timer = timers.setTimeout(() => {
        timer = undefined;
        saveVolume(String(Math.round(level * VOLUME_STEPS)));
      }, SLIDER_IDLE_MS);
    },
  };
}

export function SyncedGameSound(props: ParentProps): JSX.Element {
  return (
    <MasterSoundSettings bind={useSyncedSound}>
      {props.children}
    </MasterSoundSettings>
  );
}
