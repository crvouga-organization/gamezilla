import type { JSX } from '@solidjs/web';
import { type ParentProps, Show, untrack } from 'solid-js';
import {
  type SoundsPreference,
  SoundsPreferenceProvider,
  useOptionalSoundsPreference,
} from './contexts';

export type MasterSettings = Pick<
  SoundsPreference,
  'muted' | 'setMuted' | 'masterVolume' | 'setMasterVolume'
>;

/** Connect account settings to device controls without exposing playback. */
export function MasterSoundSettings(
  props: ParentProps<{
    readonly bind: (device: MasterSettings) => MasterSettings;
  }>
): JSX.Element {
  const device = useOptionalSoundsPreference();
  const settings = device && {
    ...device,
    ...untrack(() => props.bind(device)),
  };
  return (
    <Show when={settings} fallback={props.children} keyed>
      {(value) => (
        <SoundsPreferenceProvider value={value}>
          {props.children}
        </SoundsPreferenceProvider>
      )}
    </Show>
  );
}
