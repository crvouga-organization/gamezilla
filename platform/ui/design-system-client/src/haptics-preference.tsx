import { useOptionalVisibilityPort } from '@platform/clock-client/solid';
import { useOptionalHaptics } from '@platform/device-client/solid';
import {
  createGatedHaptics,
  type HapticsPort,
} from '@platform/device-shared/haptics';
import { createKvState } from '@platform/kv-client/solid';
import { booleanKvCodec, kvKeyword } from '@platform/kv-shared/kv-state-codec';
import { useOptionalReducedMotion } from '@platform/ui-client/theme-context';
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

const HapticsPreferenceContext = createContext<HapticsPreference | null>(null);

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
    <HapticsPreferenceContext value={{ enabled, setEnabled }}>
      {props.children}
    </HapticsPreferenceContext>
  );
}

export function useOptionalHapticsPreference(): HapticsPreference | undefined {
  return useContext(HapticsPreferenceContext) ?? undefined;
}

export function useGuardedHaptics(
  override: () => HapticsPort | undefined
): HapticsPort {
  const inherited = useOptionalHaptics();
  const preference = useOptionalHapticsPreference();
  const reducedMotion = useOptionalReducedMotion();
  const visibility = useOptionalVisibilityPort();
  return createGatedHaptics(
    () => override() ?? inherited,
    () =>
      visibility?.isVisible() !== false &&
      reducedMotion?.() !== true &&
      preference?.enabled() !== false
  );
}

export function useHapticsControlState(): HapticsPreference {
  const provided = useOptionalHapticsPreference();
  if (provided !== undefined) return provided;
  const [enabled, setEnabled] = createSignal(true);
  return { enabled, setEnabled };
}
