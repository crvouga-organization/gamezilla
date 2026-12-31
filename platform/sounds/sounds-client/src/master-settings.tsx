import type { JSX } from '@solidjs/web';
import { type ParentProps, Show } from 'solid-js';
import {
  type SoundsPreference,
  SoundsPreferenceProvider,
  useOptionalSoundsPreference,
} from './contexts';

type MasterSettings = Pick<
  SoundsPreference,
  'muted' | 'setMuted' | 'masterVolume' | 'setMasterVolume'
>;

type Edits = {
  readonly mute: (muted: boolean) => void;
  readonly volume: (level: number) => void;
};

export type SoundSyncProps = {
  readonly device: MasterSettings;
  readonly connect: (edits: Edits) => void;
};

function connectControls(device: SoundsPreference) {
  let pendingMute: boolean | undefined;
  let pendingVolume: number | undefined;
  let edits: Edits = {
    mute: (value) => {
      pendingMute = value;
    },
    volume: (value) => {
      pendingVolume = value;
    },
  };
  const connect = (ready: Edits) => {
    edits = ready;
    if (pendingMute !== undefined) ready.mute(pendingMute);
    if (pendingVolume !== undefined) ready.volume(pendingVolume);
    pendingMute = undefined;
    pendingVolume = undefined;
  };
  const value: SoundsPreference = {
    ...device,
    setMuted(next) {
      const muted = typeof next === 'function' ? next(device.muted()) : next;
      device.setMuted(muted);
      edits.mute(muted);
    },
    setMasterVolume(next) {
      const level =
        typeof next === 'function' ? next(device.masterVolume()) : next;
      device.setMasterVolume(level);
      edits.volume(level);
    },
  };
  return { value, connect, device };
}

/**
 * Apply mute and volume changes on the device immediately. When account sync
 * connects, forward the latest pending value for each control, then every edit.
 * Without a sound provider, render the children without starting sync.
 */
export function MasterSoundSettings(
  props: ParentProps<{
    readonly sync: (props: SoundSyncProps) => JSX.Element;
  }>
): JSX.Element {
  const device = useOptionalSoundsPreference();
  const controls = device && connectControls(device);
  return (
    <Show when={controls} fallback={props.children} keyed>
      {({ value, connect, device }) => (
        <SoundsPreferenceProvider value={value}>
          <props.sync device={device} connect={connect} />
          {props.children}
        </SoundsPreferenceProvider>
      )}
    </Show>
  );
}
