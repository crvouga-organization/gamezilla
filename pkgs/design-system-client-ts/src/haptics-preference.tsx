import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import {
  booleanKvCodec,
  kvKeyword,
} from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  type ParentProps,
  useContext,
} from 'solid-js';

const HAPTICS_ENABLED_ROW_KEY = kvKeyword('ui.prefs/haptics-enabled');
const HAPTICS_VALUE_ATTR = kvKeyword('ui.prefs/value');
const HAPTICS_ENABLED_CODEC = booleanKvCodec(HAPTICS_VALUE_ATTR);

export type HapticsPreference = {
  readonly enabled: Accessor<boolean>;
  readonly setEnabled: (next: boolean | ((prev: boolean) => boolean)) => void;
};

const HapticsPreferenceContext = createContext<HapticsPreference | undefined>(
  undefined
);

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
  return useContext(HapticsPreferenceContext);
}

export function useHapticsControlState(): HapticsPreference {
  const provided = useOptionalHapticsPreference();
  if (provided !== undefined) return provided;
  const [enabled, setEnabled] = createSignal(true);
  return { enabled, setEnabled };
}
