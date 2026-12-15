import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { booleanKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, type ParentProps } from 'solid-js';

const HAPTICS_ENABLED_ROW_KEY = asKeyword('ui.prefs/haptics-enabled');
const HAPTICS_VALUE_ATTR = asKeyword('ui.prefs/value');
const HAPTICS_ENABLED_CODEC = booleanKvCodec(HAPTICS_VALUE_ATTR);

export type HapticsPreference = {
  readonly enabled: Accessor<boolean>;
  readonly setEnabled: (next: boolean | ((prev: boolean) => boolean)) => void;
};

const HapticsPreferenceContext =
  defineContext<HapticsPreference>('HapticsPreference');

/**
 * Provides the persisted haptic feedback preference backed by the ambient KV store.
 */
export function HapticsPreferenceProvider(props: ParentProps): JSX.Element {
  const [enabled, setEnabled] = createKvState<boolean>({
    key: HAPTICS_ENABLED_ROW_KEY,
    default: true,
    codec: HAPTICS_ENABLED_CODEC,
  });
  return (
    <HapticsPreferenceContext.Provider value={{ enabled, setEnabled }}>
      {props.children}
    </HapticsPreferenceContext.Provider>
  );
}

export function useOptionalHapticsPreference(): HapticsPreference | undefined {
  return HapticsPreferenceContext.useOptional();
}

export function useHapticsControlState(): HapticsPreference {
  const provided = useOptionalHapticsPreference();
  if (provided !== undefined) return provided;
  const [enabled, setEnabled] = createSignal(true);
  return { enabled, setEnabled };
}
