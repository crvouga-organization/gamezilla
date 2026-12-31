import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { SoundSyncProps } from '@platform/sounds-client/master-settings';
import type { JSX } from '@solidjs/web';
import { onCleanup, untrack } from 'solid-js';
import { useBoardChoice } from './use-board-choice';

const VOLUME_STEPS = 100;
const SLIDER_IDLE_MS = 250;
const levels = Array.from({ length: VOLUME_STEPS + 1 }, (_, i) => String(i));

export function SyncedGameSound(props: SoundSyncProps): JSX.Element {
  const sound = untrack(() => props.device);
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
  untrack(() => props.connect)({
    mute: (muted) => saveMute(muted ? 'on' : 'off'),
    volume(level) {
      if (timer !== undefined) timers.clearTimeout(timer);
      timer = timers.setTimeout(() => {
        timer = undefined;
        saveVolume(String(Math.round(level * VOLUME_STEPS)));
      }, SLIDER_IDLE_MS);
    },
  });
  return null;
}
